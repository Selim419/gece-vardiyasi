"""Builds every GLB of the game.
Run: blender -b --factory-startup -P blender/models.py -- worker tokamak ...   (no names = everything)"""
import os, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.dont_write_bytecode = True
import chars
import props

BUILDERS = {"worker": chars.worker, "inspector": chars.inspector, "mouse": chars.mouse,
            "hats": chars.hats, "staches": chars.staches, **props.BUILDERS}

names = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
for n in names or list(BUILDERS):
    BUILDERS[n]()
