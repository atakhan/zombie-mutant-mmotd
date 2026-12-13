from pathlib import Path

from mmotd.config import load_config
from mmotd.game_objects import DEFAULT_OBJECT_IDS, GameObjectStore
from mmotd.model_templates import ModelTemplateStore
from mmotd.session_spec import parse_session_spec


def test_seeds_created(tmp_path: Path) -> None:
    store = GameObjectStore(tmp_path / "game_objects")
    ids = {o["id"] for o in store.list_all()}
    assert set(DEFAULT_OBJECT_IDS.values()) <= ids
    worker = store.get("gobj_worker")
    assert worker is not None
    assert worker["modelId"] == "mtpl_worker"
    assert worker["heightCm"] == 170
    zombie = store.get("gobj_zombie")
    assert zombie is not None
    assert zombie["modelId"] == "mtpl_zombie"


def test_cannot_delete_seed(tmp_path: Path) -> None:
    store = GameObjectStore(tmp_path / "game_objects")
    assert store.delete("gobj_worker") == "cannot delete seed object"


def test_save_snaps_and_validates_footprint(tmp_path: Path) -> None:
    from mmotd.game_objects import GameObject, footprint_size_errors

    store = GameObjectStore(tmp_path / "game_objects")
    obj, err = store.save(
        {
            "name": "Odd",
            "role": "worker",
            "heightCm": 175,  # snaps to 180
            "widthCm": 50,
        }
    )
    assert err is None and obj is not None
    assert obj.height_cm == 180

    tall, tall_err = store.save(
        {"name": "Tall", "role": "worker", "heightCm": 9000, "widthCm": 50}
    )
    assert tall_err is None and tall is not None
    assert tall.height_cm == 2000

    broken = GameObject(
        id="x",
        name="Broken",
        role="worker",
        model_id="",
        height_cm=175,
        width_cm=50,
        radius_cm=160,
        body_radius_cm=80,
        hp=1,
        speed=1,
        beacon_damage=1,
        territory_radius=1,
        cost=1,
        damage=1,
        range=1,
        fire_interval_sec=1,
        updated_at=0,
    )
    assert footprint_size_errors(broken) is not None


def test_save_update_and_resolve_into_game_config(tmp_path: Path) -> None:
    store = GameObjectStore(tmp_path / "game_objects")
    obj, err = store.save(
        {
            "name": "Tank Zombie",
            "role": "zombie",
            "heightCm": 180,
            "widthCm": 60,
            "hp": 99,
            "speed": 40,
            "beaconDamage": 15,
        }
    )
    assert err is None and obj is not None
    base = load_config()
    spec, spec_err = parse_session_spec(
        {"name": "T", "zombieObjectId": obj.id},
        base,
        store=store,
    )
    assert spec_err is None and spec is not None
    cfg = spec.to_game_config(base)
    assert cfg.enemy_hp == 99
    assert cfg.enemy_speed == 40
    assert cfg.enemy_beacon_damage == 15


def test_rigs_for_spec_via_object_model_ids(tmp_path: Path) -> None:
    models = ModelTemplateStore(tmp_path / "models")
    go = GameObjectStore(tmp_path / "game_objects")
    rig = {
        "kind": "building",
        "bones": [
            {
                "id": "root",
                "name": "root",
                "parentId": None,
                "x": 0,
                "y": 0,
                "z": 0,
                "rx": 0,
                "ry": 0,
                "rz": 0,
            }
        ],
        "primitives": [],
        "clips": [],
    }
    tpl, err = models.save("Beacon", rig)
    assert err is None and tpl
    go.save(
        {
            "id": "gobj_beacon",
            "name": "Beacon",
            "role": "beacon",
            "modelId": tpl.id,
            "heightCm": 400,
            "bodyRadiusCm": 80,
            "hp": 100,
            "territoryRadius": 1000,
        },
        "gobj_beacon",
    )
    base = load_config()
    spec, spec_err = parse_session_spec({"name": "R"}, base, store=go)
    assert spec_err is None and spec is not None
    resolved = models.rigs_for_spec(spec)
    assert resolved["beacon"] is not None
    assert resolved["human"] is None or isinstance(resolved["human"], (dict, type(None)))
