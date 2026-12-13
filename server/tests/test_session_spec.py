from __future__ import annotations

from mmotd.config import load_config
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
            "towerDamage": 9,
        },
        base,
    )
    assert err is None
    assert spec is not None
    cfg = spec.to_game_config(base)
    assert cfg.max_players == 4
    assert cfg.starting_gold == 10
    assert cfg.enemies_per_action == 5
    assert cfg.tower_damage == 9
    assert cfg.map_width == cfg.map_height == min(64 * 16, 2048)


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
    assert spec.camera_dict() == {"min": 200.0, "max": 4000.0, "start": 800.0, "steps": 5}

    bad, bad_err = parse_session_spec(
        {"name": "Cam", "cameraHeightMin": 500, "cameraHeightMax": 400, "cameraHeightStart": 450},
        base,
    )
    assert bad is None
    assert "cameraHeightMax" in (bad_err or "")


def test_measure_and_objects_snapped_to_cm_grid() -> None:
    base = load_config()
    spec, err = parse_session_spec(
        {
            "name": "Scale",
            "measureStepCm": 10,
            "measureMinCm": 10,
            "measureMaxCm": 2000,
            "humanHeightCm": 170,
            "humanWidthCm": 50,
            "zombieHeightCm": 170,
            "beaconHeightCm": 400,
            "outbreakRadiusCm": 160,
        },
        base,
    )
    assert err is None
    assert spec is not None
    assert spec.human_height_cm == 170
    assert spec.objects_dict()["human"]["heightCm"] == 170
    assert spec.objects_dict()["human"]["modelId"] == ""


def test_object_model_ids_roundtrip() -> None:
    base = load_config()
    spec, err = parse_session_spec(
        {
            "name": "Models",
            "beaconModelId": "mtpl_beacon",
            "humanModelId": "mtpl_nope!",
        },
        base,
    )
    assert err is None
    assert spec is not None
    assert spec.beacon_model_id == "mtpl_beacon"
    assert spec.human_model_id == "mtpl_nope"
    assert spec.objects_dict()["beacon"]["modelId"] == "mtpl_beacon"

    bad, bad_err = parse_session_spec({"name": "Scale", "humanHeightCm": 175}, base)
    assert bad is None
    assert "humanHeightCm" in (bad_err or "")


def test_snapshot_includes_measure_and_objects() -> None:
    from mmotd.protocol import decode
    from mmotd.session import GameSession

    base = load_config()
    spec, err = parse_session_spec(
        {
            "name": "Viz",
            "beaconBodyRadiusCm": 40,
            "outbreakRadiusCm": 200,
            "zombieWidthCm": 80,
            "measureStepCm": 10,
        },
        base,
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
