from __future__ import annotations

from pathlib import Path

from mmotd.section_templates import SectionTemplateStore


def test_save_load_delete(tmp_path: Path) -> None:
    path = tmp_path / "tpl.json"
    store = SectionTemplateStore(path)

    tpl, err = store.save(
        "economy",
        "Hard",
        {"startingGold": 10, "incomePerSec": 0.5, "expansionCost": 40, "extra": 1},
    )
    assert err is None
    assert tpl is not None
    assert "extra" not in tpl.values
    assert tpl.values["startingGold"] == 10
    assert path.exists()

    store2 = SectionTemplateStore(path)
    listed = store2.list_all()["economy"]
    assert len(listed) == 1
    assert listed[0]["name"] == "Hard"

    # overwrite by same name
    tpl2, err2 = store2.save("economy", "Hard", {"startingGold": 5, "incomePerSec": 1})
    assert err2 is None
    assert tpl2 is not None
    assert tpl2.id == tpl.id
    assert len(store2.list_all()["economy"]) == 1
    assert store2.list_all()["economy"][0]["values"]["startingGold"] == 5

    assert store2.delete("economy", tpl.id) is None
    assert store2.list_all()["economy"] == []
    assert store2.delete("economy", tpl.id) == "template not found"


def test_save_measure_and_objects(tmp_path: Path) -> None:
    path = tmp_path / "tpl.json"
    path.write_text('{"game":[],"economy":[]}\n', encoding="utf-8")
    store = SectionTemplateStore(path)
    m, err = store.save(
        "measure",
        "Metric",
        {"measureStepCm": "10", "measureMinCm": "10", "humanHeightCm": "170"},
    )
    assert err is None
    assert m is not None
    assert m.values == {"measureStepCm": "10"}
    o, err2 = store.save(
        "objects",
        "Tiny",
        {
            "workerObjectId": "gobj_worker",
            "zombieObjectId": "gobj_zombie",
            "beaconObjectId": "gobj_beacon",
            "outbreakObjectId": "gobj_outbreak",
            "towerObjectId": "gobj_tower",
            "humanWidthCm": "20",
        },
    )
    assert err2 is None
    assert o is not None
    listed = store.list_all()
    assert listed["measure"][0]["name"] == "Metric"
    assert listed["objects"][0]["values"]["beaconObjectId"] == "gobj_beacon"
    assert "humanWidthCm" not in listed["objects"][0]["values"]


def test_invalid_section(tmp_path: Path) -> None:
    store = SectionTemplateStore(tmp_path / "t.json")
    tpl, err = store.save("nope", "X", {})
    assert tpl is None
    assert err == "invalid section"
