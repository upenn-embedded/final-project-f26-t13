"""Host check for the GPS UART migration; no board or network access."""
from pathlib import Path
import subprocess
import tempfile

root = Path(__file__).resolve().parent.parent
with tempfile.TemporaryDirectory(prefix="paw-gps-check-") as tmp:
    obj = str(Path(tmp) / "gps.o")
    binary = str(Path(tmp) / "gps-test")
    flags = ["-Wall", "-Wextra", "-Werror", "-fsanitize=address,undefined"]
    subprocess.run(["cc", "-std=c11", *flags, "-c", str(root / "atmega/gps.c"),
                    "-o", obj], check=True)
    subprocess.run(["c++", "-std=c++11", *flags, str(root / "tests/gps_bridge_test.cpp"),
                    obj, "-o", binary], check=True)
    subprocess.run([binary], check=True)
