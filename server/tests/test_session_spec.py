from __future__ import annotations

from mmotd.config import load_config
from mmotd.game_objects import GameObjectStore
from mmotd.session_spec import parse_session_spec


def test_parse_applies_economy_and_world_size() -> None:
    base = load_config()
    spec, err = parse_session_spec(
        {
            "name": "Hard",
            "maxPlayers": 4,
            "worldSize": 64,
            "outbreakCount": 3,
            "placement": "ring",
            "startingGold": 10,
            "enemiesPerAction": 5,
        },
        base,
    )
    assert err is None
    assert spec is not None
    cfg = spec.to_game_config(base)
    assert cfg.max_players == 4
    assert cfg.starting_gold == 10
    assert cfg.enemies_per_action == 5
    # tower / enemy / beacon combat come from resolved game objects (seeds)
    assert cfg.tower_damage == spec.tower.damage
    assert cfg.enemy_hp == spec.zombie.hp
    assert cfg.beacon_hp == spec.beacon.hp
    assert cfg.map_width == cfg.map_height == 64 * 100  # metres → cm


def test_private_requires_code() -> None:
    base = load_config()
    spec, err = parse_session_spec({"name": "P", "access": "private"}, base)
    assert spec is None
    assert err is not None


def test_invalid_world_size() -> None:
    base = load_config()
    spec, err = parse_session_spec({"name": "P", "worldSize": 48}, base)
    assert spec is None
    assert "worldSize" in (err or "")


def test_camera_limits_parsed_and_validated() -> None:
    base = load_config()
    spec, err = parse_session_spec(
        {
            "name": "Cam",
            "cameraHeightMin": 200,
            "cameraHeightMax": 4000,
            "cameraHeightStart": 800,
        },
        base,
    )
    assert err is None
    assert spec is not None
    assert spec.camera_height_min == 200
    assert spec.camera_height_max == 4000
    assert spec.camera_height_start == 800
    # default worldSize 32 → side 3200 cm; form max 4000 still wins over 3200*1.15
    assert spec.camera_dict() == {"min": 200.0, "max": 4000.0, "start": 800.0}

    wide, wide_err = parse_session_spec(
        {
            "name": "Wide",
            "worldSize": 256,
            "cameraHeightMin": 200,
            "cameraHeightMax": 4000,
            "cameraHeightStart": 800,
        },
        base,
    )
    assert wide_err is None and wide is not None
    cam = wide.camera_dict()
    assert cam["max"] >= 256 * 100
    assert cam["max"] > 4000

    bad, bad_err = parse_session_spec(
        {"name": "Cam", "cameraHeightMin": 500, "cameraHeightMax": 400, "cameraHeightStart": 450},
        base,
    )
    assert bad is None
    assert "cameraHeightMax" in (bad_err or "")


def test_measure_and_objects_from_game_objects(tmp_path) -> None:
    base = load_config()
    store = GameObjectStore(tmp_path / "game_objects")
    spec, err = parse_session_spec(
        {
            "name": "Scale",
            "measureStepCm": 10,
            "measureMinCm": 10,
            "measureMaxCm": 2000,
            "workerObjectId": "gobj_worker",
            "beaconObjectId": "gobj_beacon",
        },
        base,
        store=store,
    )
    assert err is None
    assert spec is not None
    assert spec.worker.height_cm == 170
    assert spec.objects_dict()["human"]["heightCm"] == 170
    assert spec.objects_dict()["human"]["modelId"] == "mtpl_worker"
    assert spec.objects_dict()["beacon"]["modelId"] == "mtpl_beacon"
    assert spec.measure_dict()["humanHeightCm"] == 170


def test_object_ids_resolve_and_public_dict(tmp_path) -> None:
    base = load_config()
    store = GameObjectStore(tmp_path / "game_objects")
    spec, err = parse_session_spec(
        {
            "name": "Models",
            "beaconObjectId": "gobj_beacon",
            "workerObjectId": "gobj_worker",
        },
        base,
        store=store,
    )
    assert err is None
    assert spec is not None
    assert spec.beacon_object_id == "gobj_beacon"
    assert spec.worker.model_id == "mtpl_worker"
    pub = spec.to_public_dict()
    assert pub["beaconObjectId"] == "gobj_beacon"
    assert "beaconHp" not in pub
    assert "humanModelId" not in pub


def test_snapshot_includes_measure_and_objects(tmp_path) -> None:
    from mmotd.protocol import decode
    from mmotd.session import GameSession

    base = load_config()
    store = GameObjectStore(tmp_path / "game_objects")
    # Customize footprints via save
    store.save(
        {
            "name": "Fat Zombie",
            "role": "zombie",
            "heightCm": 170,
            "widthCm": 80,
            "hp": 20,
            "speed": 60,
            "beaconDamage": 10,
        },
        None,
    )
    zid = next(o["id"] for o in store.list_all() if o["name"] == "Fat Zombie")
    store.save(
        {
            "id": "gobj_beacon",
            "name": "Beacon",
            "role": "beacon",
            "modelId": "mtpl_beacon",
            "heightCm": 400,
            "bodyRadiusCm": 40,
            "hp": 100,
            "territoryRadius": 1000,
        },
        "gobj_beacon",
    )
    store.save(
        {
            "id": "gobj_outbreak",
            "name": "Outbreak",
            "role": "outbreak",
            "heightCm": 250,
            "radiusCm": 200,
        },
        "gobj_outbreak",
    )

    spec, err = parse_session_spec(
        {
            "name": "Viz",
            "zombieObjectId": zid,
            "beaconObjectId": "gobj_beacon",
            "outbreakObjectId": "gobj_outbreak",
            "measureStepCm": 10,
        },
        base,
        store=store,
    )
    assert err is None
    assert spec is not None
    session = GameSession(
        session_id="s_viz",
        name=spec.name,
        cfg=spec.to_game_config(base),
        spec=spec,
    )
    snap = decode(session.snapshot_payload())
    assert snap["objects"]["beacon"]["radiusCm"] == 40
    assert snap["objects"]["outbreak"]["radiusCm"] == 200
    assert snap["objects"]["zombie"]["widthCm"] == 80
    assert snap["measure"]["stepCm"] == 10
