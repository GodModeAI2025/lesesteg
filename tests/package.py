"""Create, inspect and extract the standalone distribution within this checkout."""
import hashlib
from pathlib import Path
import tempfile
import zipfile

files = [Path(name) for name in ('index.html', 'sw.js', 'README.md', 'PRUEFUNG.md')]
files.extend(sorted(Path('licenses').glob('*.txt')))
target = Path('Lesesteg-1.0.0.zip')
prefix = 'Lesesteg/'
digests = {str(f):hashlib.sha256(f.read_bytes()).hexdigest() for f in files}
manifest = ''.join(f'{digest}  {name}\n' for name, digest in digests.items())
with zipfile.ZipFile(target, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=9) as package:
    for f in files:
        assert not f.is_symlink()
        package.write(f, prefix+str(f))
    package.writestr(prefix+'SHA256SUMS.txt', manifest)
extracted = Path(tempfile.mkdtemp(prefix='dist-', dir='.work'))
with zipfile.ZipFile(target) as package:
    assert package.testzip() is None
    assert len(package.namelist()) == len(files)+1
    package.extractall(extracted)
for name, digest in digests.items():
    assert hashlib.sha256((extracted/prefix/name).read_bytes()).hexdigest() == digest
print(extracted/prefix)
