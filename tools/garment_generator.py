#!/usr/bin/env python3
"""Make skirts and trousers for XRTailor from tailoring measurements.

Flat pattern pieces are drafted from the sizes, sewn together, and draped on the character by
a cloth simulation. Needs Python 3.8+ and numpy.
See docs/en/source/common/garment_generator.md.

  tools/garment_generator.py file examples/gltf/garments/JQR.json
  tools/garment_generator.py skirt --length 60 --hem 180 --style lower_a-line
  tools/garment_generator.py trousers --knee 50 --hem 60 --style lower_flared

Sizes are finished garment sizes in centimeters, circumferences are measured all the way round.
"""
import argparse
import json
import math
import os
import pathlib
import sys

# The meshes are small: more threads only make numpy slower.
os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")

try:
    import numpy as np
except ImportError:
    sys.exit("Error: numpy is required (on Debian and Ubuntu: apt install python3-numpy)")

from garment import GarmentError
from garment.body import Body
from garment.drape import drape
from garment.pattern import draft_skirt, draft_trousers, write_svg
from garment.sewing import SewnMesh

TOOLS = pathlib.Path(__file__).resolve().parent
DEFAULT_CHARACTER = TOOLS.parent / "examples/gltf/garments/JQR.json"

# Sizes of each garment type: name -> (default, description).
SKIRT = {
    "waist": (84, "waist circumference"),
    "hip": (None, "hip circumference; adds a yoke from waist to hip"),
    "hem": (210, "circumference of the lower edge"),
    "length": (50, "length from waist to hem, along the fabric"),
    "hip_depth": (20, "height of the yoke, when hip is given"),
}
TROUSERS = {
    "waist": (84, "waist circumference"),
    "hip": (96, "hip circumference"),
    "thigh": (58, "thigh circumference, 8 cm below the crotch"),
    "knee": (47, "knee circumference"),
    "hem": (44, "circumference of the lower edge of a leg"),
    "rise": (23, "height from crotch to waist"),
    "inseam": (71, "height from hem to crotch"),
    "hip_depth": (10, "height from hip to waist"),
}
COMMON = {
    "waist_height": (None, "height of the garment's waist above the floor"),
    "edge": (1.6, "average edge length of the mesh, smaller is finer and slower"),
    "mass": (1.0, "MASS written to the garment config"),
    "waist_stiffness": (0.2, "how strongly the waist follows the body, from 0 to 1"),
}
TYPES = {"skirt": (SKIRT, draft_skirt), "trousers": (TROUSERS, draft_trousers)}
TIGHT = 1.15  # stretch of the worst 1% of the fabric above which it does not fit the body


class Character:
    def __init__(self, path):
        self.path = pathlib.Path(path)
        data = json.loads(self.path.read_text())
        for key in ("character", "model", "waist_height"):
            if key not in data:
                raise GarmentError(f"{path}: {key} is missing")
        self.name, self.waist_height = data["character"], data["waist_height"]
        self.model = self.path.parent / data["model"]
        self.garments = data.get("garments", {})
        self.bodies = {}

    def body(self, waist_height):
        if waist_height not in self.bodies:
            self.bodies[waist_height] = Body(self.model, waist_height + 6)
        return self.bodies[waist_height]


def complete(kind, given, character):
    """Checks the sizes and adds the defaults."""
    known = {**TYPES[kind][0], **COMMON}
    unknown = set(given) - set(known)
    if unknown:
        raise GarmentError(f"unknown sizes for {kind}: {', '.join(sorted(unknown))}")
    size = {name: default for name, (default, _) in known.items()}
    size["waist_height"] = character.waist_height
    size.update(given)
    for name, value in size.items():
        if value is None and name == "hip":
            continue
        if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
            raise GarmentError(f"{name} must be a number")
        if value <= 0 and name != "waist_stiffness":
            raise GarmentError(f"{name} must be more than 0")
    if not 0 <= size["waist_stiffness"] <= 1:
        raise GarmentError("waist_stiffness must be between 0 and 1")
    return size


def write_obj(path, vertices, faces):
    a, b, c = (vertices[faces[:, k]] for k in range(3))
    normal = np.zeros_like(vertices)
    for k in range(3):
        np.add.at(normal, faces[:, k], np.cross(b - a, c - a))
    normal /= np.linalg.norm(normal, axis=1).clip(1e-9)[:, None]
    lines = ["v %.6f %.6f %.6f" % tuple(v) for v in vertices / 100]
    lines += ["vn %.4f %.4f %.4f" % tuple(n) for n in normal]
    lines += ["f %d//%d %d//%d %d//%d" % (i, i, j, j, k, k) for i, j, k in (faces + 1).tolist()]
    path.write_text("\n".join(lines) + "\n")


def make(character, style, kind, given, output, only_if_changed=False):
    base = pathlib.Path(output) / "Garment" / character.name
    paths = [base / "Template" / f"{style}.obj", base / "Pattern" / f"{style}.svg",
             base / "Config" / f"{style}.json"]
    if only_if_changed and all(p.exists() for p in paths):
        sources = [character.path, character.model, pathlib.Path(__file__), *TOOLS.glob("garment/*.py")]
        if min(p.stat().st_mtime for p in paths) > max(p.stat().st_mtime for p in sources):
            print(f"{style}: up to date")
            return

    size = complete(kind, given, character)
    body = character.body(size["waist_height"])
    pieces = TYPES[kind][1](size, body)
    mesh = SewnMesh(pieces, size["edge"])
    vertices, stretch = drape(mesh, body, size["edge"])
    if not np.isfinite(vertices).all():
        raise GarmentError(f"{style}: the draping simulation failed")
    if vertices[:, 1].min() < 0:
        raise GarmentError(f"{style}: the garment goes through the floor, make it shorter")
    worst = np.percentile(stretch, 99)
    if worst > TIGHT:
        raise GarmentError(f"{style}: too tight for this body, the fabric would have to stretch "
                           f"by {100 * (worst - 1):.0f}% in places")

    # XRTailor extends one waist vertex to the whole edge. The front one is also the reference
    # for its long range attachments.
    front = int(mesh.waist[vertices[mesh.waist, 2].argmax()])
    empty = {"INDICES": [], "STIFFNESS": [], "DISTANCE": []}
    config = {
        "STYLE": style,
        "MASS": size["mass"],
        "ATTACHED_INDICES": [front],
        "BINDING": {
            "NEIGHBOR": empty,
            "BOUNDARY": {"INDICES": [front], "STIFFNESS": [size["waist_stiffness"]], "DISTANCE": [0.0]},
            "NONMANIFOLD_EDGES": empty,
        },
    }
    for path in paths:
        path.parent.mkdir(parents=True, exist_ok=True)
    write_obj(paths[0], vertices, mesh.faces)
    write_svg(pieces, paths[1])
    paths[2].write_text(json.dumps(config, indent=4) + "\n")
    print(f"{style}: {len(pieces)} pieces, {len(vertices)} vertices, {len(mesh.faces)} triangles, "
          f"stretch {100 * (stretch.mean() - 1):.1f}% on average, "
          f"{100 * (worst - 1):.1f}% for the worst 1% -> {paths[0]}")


def main():
    parser = argparse.ArgumentParser(description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    commands = parser.add_subparsers(dest="command", required=True)
    for kind, (sizes, _) in TYPES.items():
        command = commands.add_parser(kind, help=f"make {kind} from sizes given as options")
        for name, (default, text) in {**sizes, **COMMON}.items():
            suffix = "" if default is None else f" (default: {default:g})"
            command.add_argument("--" + name.replace("_", "-"), type=float, metavar="N",
                                 help=text + suffix)
        command.add_argument("--style", default=f"lower_{kind}", help="name used in CLOTH_STYLES")
        command.add_argument("--character", default=DEFAULT_CHARACTER, metavar="FILE",
                             help="character file (default: the dancer of the glTF example)")
    command = commands.add_parser("file", help="make all the garments of a character file")
    command.add_argument("character", metavar="file")
    command.add_argument("--if-changed", action="store_true",
                         help="skip garments that are newer than the character file and the generator")
    for command in commands.choices.values():
        command.add_argument("--output", default="Assets", metavar="DIR",
                             help="asset directory to write to (default: Assets)")
    args = parser.parse_args()

    try:
        character = Character(args.character)
        if args.command == "file":
            for style, garment in character.garments.items():
                sizes = dict(garment)
                kind = sizes.pop("type", None)
                if kind not in TYPES:
                    raise GarmentError(f"{style}: type must be one of {', '.join(TYPES)}")
                make(character, style, kind, sizes, args.output, args.if_changed)
        else:
            names = {**TYPES[args.command][0], **COMMON}
            sizes = {n: getattr(args, n) for n in names if getattr(args, n) is not None}
            make(character, args.style, args.command, sizes, args.output)
    except (GarmentError, OSError, json.JSONDecodeError) as error:
        sys.exit(f"Error: {error}")


if __name__ == "__main__":
    main()
