import os
import sys
from pathlib import Path

# Make the package importable when running `python -m pytest -q` from the
# package directory without an editable install.
ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
