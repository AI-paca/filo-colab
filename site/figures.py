"""Copy the seven original illustrations from the article, in document order."""

from pathlib import Path
import sys
from xml.etree import ElementTree
from zipfile import ZipFile

destination = Path(__file__).parent / "public" / "figures"
destination.mkdir(parents=True, exist_ok=True)
with ZipFile(sys.argv[1]) as doc:
    links = {
        item.get("Id"): item.get("Target")
        for item in ElementTree.fromstring(doc.read("word/_rels/document.xml.rels"))
    }
    body = ElementTree.fromstring(doc.read("word/document.xml"))
    images = body.findall(".//{*}blip")
    assert len(images) == 7
    for n, img in enumerate(images, 1):
        key = img.get("{http://schemas.openxmlformats.org/officeDocument/2006/relationships}embed")
        path = links[key]
        assert path.startswith("media/") and path.endswith(".png")
        (destination / f"{n}.png").write_bytes(doc.read("word/" + path))
