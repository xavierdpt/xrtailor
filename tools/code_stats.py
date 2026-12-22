"""Measure the languages, lines of code and functions of the files tracked by git.

Prints Markdown tables to the standard output. languages.md was started from this output but is
edited by hand, so this script never writes to it: compare the output with it and copy what changed.

Needs a few packages, which can go in a virtual environment:

    python3 -m venv /tmp/code-stats
    /tmp/code-stats/bin/pip install tree-sitter==0.27.0 tree-sitter-cpp==0.23.4 \\
        tree-sitter-cuda==0.21.2 tree-sitter-python==0.25.0
    /tmp/code-stats/bin/python tools/code_stats.py > output/languages.md
"""

import re
import subprocess
from pathlib import Path

import tree_sitter
import tree_sitter_cpp
import tree_sitter_cuda
import tree_sitter_python

ROOT = Path(__file__).resolve().parent.parent
# Licenses, and the document made from these figures
EXCLUDED = ("docs/licenses/", "languages.md")
CODE = ["CUDA C++", "C++", "C", "Python", "GLSL", "CMake", "Shell", "Dockerfile", "Batch"]
DATA = ["JSON", "YAML", "Markdown"]
SUFFIXES = {
    ".cu": "CUDA C++", ".cuh": "CUDA C++", ".cpp": "C++", ".hpp": "C++", ".h": "C++", ".c": "C",
    ".py": "Python", ".vert": "GLSL", ".frag": "GLSL", ".geom": "GLSL", ".cmake": "CMake",
    ".sh": "Shell", ".bat": "Batch", ".json": "JSON", ".yaml": "YAML", ".md": "Markdown",
}
GRAMMARS = {"CUDA C++": tree_sitter_cuda, "C++": tree_sitter_cpp, "C": tree_sitter_cpp,
            "GLSL": tree_sitter_cpp, "Python": tree_sitter_python}
FUNCTION_PATTERNS = {
    "Shell": r"\s*(?:function\s+)?(\w+)\s*\(\)\s*\{",
    "CMake": r"(?i)\s*(?:function|macro)\s*\(\s*(\w+)",
}
SCOPES = ("class_specifier", "struct_specifier", "class_definition", "function_definition")


def git(*args):
    return subprocess.check_output(["git", "-C", str(ROOT), *args], text=True).strip()


def language(path):
    file = Path(path)
    if file.name == "CMakeLists.txt":
        return "CMake"
    if "Dockerfile" in file.name:
        return "Dockerfile"
    if file.name == "Version.hpp.in":
        return "C++"
    if file.name == "helper_math.h":
        return "CUDA C++"
    if path.startswith("3rd_party/glad/") or file.name.startswith(("stb_", "imstb_")):
        return "C"
    return SUFFIXES.get(file.suffix)


def walk(root):
    stack = [root]
    while stack:
        node = stack.pop()
        yield node
        stack.extend(node.children)


def name_node(node):
    """The node with the name of a C++ function, below its pointer and reference declarators."""
    while node is not None and node.type not in ("function_declarator", "operator_cast"):
        # A conversion operator defined outside its class is a qualified name
        if node.type == "qualified_identifier" and b"operator" in node.text:
            return node
        node = node.child_by_field_name("declarator") or next(
            (c for c in node.children if c.type.endswith("declarator")), None)
    if node is None or node.type == "operator_cast":
        return node
    return node.child_by_field_name("declarator")


def find_function(node, source, lang):
    """(line, name, is a kernel) if the node defines a function with a body, or else None."""
    if lang == "Python":
        if node.type != "function_definition":
            return None
        name = node.child_by_field_name("name")
        signature = b""
    else:
        if node.type == "function_definition":
            if not {c.type for c in node.children} & {"compound_statement", "try_statement"}:
                return None  # = default or = delete
            body = node.child_by_field_name("body")
        elif node.type == "field_declaration":
            # "void F() {};" in a class is parsed as a member with a default value
            body = node.child_by_field_name("default_value")
            declarator = node.child_by_field_name("declarator")
            if (body is None or body.text != b"{}" or declarator is None
                    or declarator.type != "function_declarator"):
                return None
        else:
            return None
        signature = source[node.start_byte:body.start_byte if body else node.end_byte]
        if lang == "GLSL" and b"(" not in signature:
            return None  # interface block, such as "in VS {...}"
        name = name_node(node.child_by_field_name("declarator"))

    text = "?" if name is None else " ".join(name.text.decode("utf8", "replace").split())
    if "operator " in text:
        text = re.sub(r"\s*\(\s*\).*$", "", text)
    scopes = []
    parent = node.parent
    while parent is not None:
        scope = parent.child_by_field_name("name") if parent.type in SCOPES else None
        if scope is not None:
            scopes.append(scope.text.decode("utf8", "replace"))
        parent = parent.parent
    separator = "." if lang == "Python" else "::"
    line = (name or node).start_point[0] + 1
    return line, separator.join(scopes[::-1] + [text]), b"__global__" in signature


def is_comment(node, lang):
    if node.type == "comment":
        return True
    return (lang == "Python" and node.type == "expression_statement"
            and node.child_count == 1 and node.children[0].type == "string")


def measure(path):
    lang = language(path)
    data = (ROOT / path).read_bytes()
    if data.startswith(b"\xef\xbb\xbf"):
        data = data[3:]
    lines = data.decode("utf8", "replace").split("\n")
    if lines[-1] == "":
        lines.pop()
    blank = sum(not line.strip() for line in lines)
    functions = None

    if lang in GRAMMARS:
        source = data
        if lang == "GLSL":
            source = re.sub(rb"(?m)^\s*#version.*$", lambda m: b" " * len(m[0]), data)
        parser = tree_sitter.Parser(tree_sitter.Language(GRAMMARS[lang].language()))
        uncommented = bytearray(data)
        functions = []
        for node in walk(parser.parse(source).root_node):
            if is_comment(node, lang):
                for i in range(node.start_byte, node.end_byte):
                    if uncommented[i] not in b"\r\n":
                        uncommented[i] = ord(" ")
            else:
                function = find_function(node, source, lang)
                if function:
                    functions.append(function)
        functions.sort()
        code = sum(bool(line.strip()) for line in bytes(uncommented).split(b"\n"))
    else:
        comments = 0
        if lang in ("Shell", "CMake", "Dockerfile", "YAML"):
            comments = sum(line.strip().startswith("#") and not (i == 0 and line.startswith("#!"))
                           for i, line in enumerate(lines))
        code = len(lines) - blank - comments
        if lang in FUNCTION_PATTERNS:
            matches = ((i, re.match(FUNCTION_PATTERNS[lang], line))
                       for i, line in enumerate(lines, 1))
            functions = [(i, m[1], False) for i, m in matches if m]

    return {"path": path, "lang": lang, "total": len(lines), "code": code, "blank": blank,
            "comments": len(lines) - blank - code, "functions": functions}


def function_count(files):
    if all(f["functions"] is None for f in files):
        return "–"
    return f"{sum(len(f['functions'] or []) for f in files):,}"


def print_table(header, rows):
    """Print a table whose first column is text and whose other columns are numbers."""
    print("| " + " | ".join(header) + " |")
    print("|---|" + "--:|" * (len(header) - 1))
    for row in rows:
        print("| " + " | ".join(f"{c:,}" if isinstance(c, int) else c for c in row) + " |")
    print()


def print_summary(files, languages, total=False):
    def row(title, group):
        return [title, len(group), *(sum(f[k] for f in group)
                                     for k in ("code", "comments", "blank", "total")),
                function_count(group)]

    groups = [(lang, [f for f in files if f["lang"] == lang]) for lang in languages]
    rows = [row(lang, group) for lang, group in groups if group]
    if total:
        rows.append(row("**Total**", [f for _, group in groups for f in group]))
    print_table(["Language", "Files", "Code", "Comments", "Blank", "Total lines", "Functions"], rows)


def print_files(files):
    print_table(["File", "Code", "Total lines", "Functions"],
                [[f"`{f['path']}`", f["code"], f["total"], function_count([f])] for f in files])


def print_functions(file):
    kernels = any(kernel for _, _, kernel in file["functions"])
    print(f"#### `{file['path']}`\n")
    print("| Line | Function |" + (" Kernel |" if kernels else ""))
    print("|--:|---|" + (":-:|" if kernels else ""))
    for line, name, kernel in file["functions"]:
        print(f"| {line} | `{name}` |" + ((" **K** |" if kernel else " |") if kernels else ""))
    print()


def main():
    paths = [p for p in git("ls-files").splitlines()
             if language(p) and not p.startswith(EXCLUDED) and (ROOT / p).is_file()]
    files = [measure(p) for p in paths]
    own = [f for f in files if not f["path"].startswith("3rd_party/")]
    vendored = [f for f in files if f["path"].startswith("3rd_party/") and f["lang"] in CODE]

    print(f"# Languages\n\nMeasured at commit `{git('rev-parse', 'HEAD')}`")
    if git("status", "--porcelain", "--untracked-files=no"):
        print("with uncommitted changes to tracked files")
    print("\n## Summary\n")
    print_summary(own, CODE, total=True)
    print_summary(own, DATA)
    kernels = sum(kernel for f in own for _, _, kernel in f["functions"] or [])
    print(f"{kernels} of the CUDA C++ functions are kernels.\n")

    print("## Third-party code\n\nFunction counts are approximate.\n")
    print_summary(vendored, CODE, total=True)
    print_files(vendored)

    print("## Files by language\n")
    for lang in CODE + DATA:
        group = [f for f in own if f["lang"] == lang]
        if group:
            print(f"### {lang}\n")
            print_files(group)

    print("## Functions by file\n")
    for lang in CODE:
        group = [f for f in own if f["lang"] == lang and f["functions"]]
        if group:
            print(f"### Functions in {lang}\n")
            for file in group:
                print_functions(file)


if __name__ == "__main__":
    main()
