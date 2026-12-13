from pathlib import Path

from mmotd.session_templates import SessionTemplateStore


def test_session_template_crud(tmp_path: Path) -> None:
    path = tmp_path / "session_templates.json"
    store = SessionTemplateStore(path)
    spec = {"name": "Arena", "maxPlayers": 4, "worldSize": 64}
    tpl, err = store.save("Standard", spec)
    assert err is None
    assert tpl is not None
    assert tpl.name == "Standard"
    assert store.get(tpl.id) is not None

    tpl2, err2 = store.save("Standard v2", {**spec, "name": "Arena 2"}, tpl.id)
    assert err2 is None
    assert tpl2 is not None
    assert tpl2.name == "Standard v2"

    assert store.delete(tpl.id) is None
    assert store.delete(tpl.id) == "template not found"