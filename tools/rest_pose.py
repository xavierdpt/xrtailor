#!/usr/bin/env python3
"""Write a character in its rest pose as an .obj file, for the obstacles of the universal pipeline.

Needs Python 3.8+ and numpy.

  tools/rest_pose.py examples/gltf/jqr_dance.glb Assets/Character/JQR.obj

The generated garments are draped on this pose, so they fit without moving them. The .obj file
is in meters.
"""
import argparse
import pathlib
import sys

try:
    import numpy as np
except ImportError:
    sys.exit("Error: numpy is required (on Debian and Ubuntu: apt install python3-numpy)")

from garment import GarmentError
from garment.body import load
from garment_generator import write_obj


def weld(vertices, faces):
    """Merges vertices at the same place: .glb files repeat them where normals or colors change."""
    _, first, number = np.unique(vertices.round(4), axis=0, return_index=True, return_inverse=True)
    faces = number.reshape(-1)[faces]
    a, b, c = faces.T
    faces = faces[(a != b) & (b != c) & (c != a)]
    used, faces = np.unique(faces, return_inverse=True)
    return vertices[first[used]], faces.reshape(-1, 3)


def main():
    parser = argparse.ArgumentParser(description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("model", type=pathlib.Path, help="the .glb file")
    parser.add_argument("output", type=pathlib.Path, help="the .obj file to write")
    args = parser.parse_args()

    try:
        vertices, faces, _ = load(args.model, arms=True)
        vertices, faces = weld(vertices, faces)
        args.output.parent.mkdir(parents=True, exist_ok=True)
        write_obj(args.output, vertices, faces)
    except (GarmentError, OSError) as error:
        sys.exit(f"Error: {error}")
    print(f"{len(vertices)} vertices, {len(faces)} triangles, "
          f"{np.ptp(vertices[:, 1]) / 100:.2f} m tall -> {args.output}")


if __name__ == "__main__":
    main()
