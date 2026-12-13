from pathlib import Path

from mmotd.model_templates import ModelTemplateStore


def test_model_template_crud(tmp_path: Path) -> None:
    store = ModelTemplateStore(tmp_path / "models")
    rig = {
        "kind": "worker",
        "bones": [{"id": "root", "name": "root", "parentId": None, "x": 0, "y": 0, "z": 0, "rx": 0, "ry": 0, "rz": 0}],
        "primitives": [
            {
                "id": "p1",
                "name": "torso",
                "boneId": "root",
                "shape": "box",
                "x": 0,
                "y": 0,
                "z": 20,
                "sx": 20,
                "sy": 12,
                "sz": 40,
                "color": "#4caf7a",
            }
        ],
        "clips": [
            {
                "id": "idle",
                "name": "idle",
                "durationMs": 800,
                "loop": True,
                "tracks": [{"boneId": "root", "keys": [{"t": 0, "x": 0, "y": 0, "z": 0, "rx": 0, "ry": 0, "rz": 0}]}],
            }
        ],
    }
    tpl, err = store.save("Worker A", rig)
    assert err is None
    assert tpl is not None
    assert tpl.kind == "worker"
    assert len(store.list_all()) == 1

    tpl2, err2 = store.save("Worker A2", {**rig, "kind": "zombie"}, tpl.id)
    assert err2 is None
    assert tpl2 is not None
    assert tpl2.name == "Worker A2"

    assert store.delete(tpl.id) is None
    assert store.delete(tpl.id) == "template not found"
    leftover = list((tmp_path / "models").glob("*/*.json"))
    assert leftover == []


def test_rigs_for_spec_missing_is_none(tmp_path: Path) -> None:
    store = ModelTemplateStore(tmp_path / "models")
    rig = {
        "kind": "building",
        "bones": [{"id": "root", "name": "root", "parentId": None, "x": 0, "y": 0, "z": 0, "rx": 0, "ry": 0, "rz": 0}],
        "primitives": [],
        "clips": [],
    }
    tpl, err = store.save("Beacon", rig)
    assert err is None and tpl

    class Spec:
        human_model_id = ""
        zombie_model_id = "nope"
        beacon_model_id = tpl.id
        outbreak_model_id = ""

    resolved = store.rigs_for_spec(Spec())
    assert resolved["human"] is None
    assert resolved["zombie"] is None
    assert resolved["beacon"] is not None
    assert resolved["beacon"]["kind"] == "building"


def test_model_one_file_per_template(tmp_path: Path) -> None:
    store = ModelTemplateStore(tmp_path / "models")
    rig = {
        "kind": "building",
        "bones": [{"id": "root", "name": "root", "parentId": None, "x": 0, "y": 0, "z": 0, "rx": 0, "ry": 0, "rz": 0}],
        "primitives": [],
        "clips": [],
    }
    a, err = store.save("A", rig)
    b, err2 = store.save("B", {**rig, "kind": "tower"})
    assert err is None and err2 is None and a and b
    files = sorted(p.relative_to(tmp_path / "models").as_posix() for p in (tmp_path / "models").glob("*/*.json"))
    assert files == [f"building/{a.id}.json", f"tower/{b.id}.json"]


def test_migrates_legacy_blob(tmp_path: Path) -> None:
    from mmotd.persist import write_json

    write_json(
        tmp_path / "model_templates.json",
        [
            {
                "id": "mtpl_legacy",
                "name": "Old",
                "kind": "zombie",
                "rig": {
                    "kind": "zombie",
                    "bones": [
                        {"id": "root", "name": "root", "parentId": None, "x": 0, "y": 0, "z": 0, "rx": 0, "ry": 0, "rz": 0}
                    ],
                    "primitives": [],
                    "clips": [],
                },
            }
        ],
    )
    store = ModelTemplateStore(tmp_path / "models")
    names = [i["name"] for i in store.list_all()]
    assert names == ["Old"]
    dest = tmp_path / "models" / "zombie" / "mtpl_legacy.json"
    assert dest.is_file()
    assert not (tmp_path / "model_templates.json").exists()
