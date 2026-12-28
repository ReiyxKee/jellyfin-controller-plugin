#!/usr/bin/env python3
"""Release helper: set_extension_version.py <manifest.json> <version>"""
import json
import pathlib
import sys

path = pathlib.Path(sys.argv[1])
data = json.loads(path.read_text(encoding="utf-8"))
data["version"] = sys.argv[2]
path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
