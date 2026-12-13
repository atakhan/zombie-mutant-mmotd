from pathlib import Path

from mmotd.persist import data_dir, data_path, write_json
from mmotd.model_templates import ModelTemplateStore


def test_write_json_replace(tmp_path: Path) -> None:
    path = tmp_path / "a.json"
    write_json(path, [{"ok": 1}])
    write_json(path, [{"ok": 2}])
    assert not path.with_name("a.json.tmp").exists()
    text = path.read_text(encoding="utf-8")
    assert '"ok": 2' in text


def test_model_store_survives_reload(tmp_path: Path) -> None:
    path = tmp_path / "models"
    a = ModelTemplateStore(path)
    rig = {
        "kind": "tower",
        "bones": [{"id": "root", "name": "root", "parentId": None, "x": 0, "y": 0, "z": 0, "rx": 0, "ry": 0, "rz": 0}],
        "primitives": [],
        "clips": [],
    }
    tpl, err = a.save("Keep me", rig)
    assert err is None and tpl is not None
    b = ModelTemplateStore(path)
    names = [i["name"] for i in b.list_all()]
    assert names == ["Keep me"]


def test_data_dir_env(tmp_path: Path, monkeypatch) -> None:
    monkeypatch.setenv("MMOTD_DATA_DIR", str(tmp_path))
    assert data_dir() == tmp_path.resolve()
    assert data_path("models") == tmp_path.resolve() / "models"
