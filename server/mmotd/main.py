from __future__ import annotations

import argparse
import asyncio
import logging
import os
from pathlib import Path

from websockets.asyncio.server import serve

from mmotd.config import load_config
from mmotd.protocol import decode, encode, error_message
from mmotd.session_hub import SessionHub

log = logging.getLogger("mmotd")

DEFAULT_ADMIN_PASSWORD = "admin"


async def run_server(
    host: str,
    port: int,
    config_path: Path | None,
    admin_password: str,
) -> None:
    cfg = load_config(config_path)
    hub = SessionHub(cfg=cfg, admin_password=admin_password)

    async def handler(ws) -> None:
        hub.connect(ws)
        remote = getattr(ws, "remote_address", None)
        log.info("client connected %s", remote)
        try:
            async for raw in ws:
                try:
                    data = decode(raw if isinstance(raw, str) else raw.decode("utf-8"))
                except Exception as exc:
                    await ws.send(encode(error_message(f"bad message: {exc}")))
                    continue
                await hub.handle_message(ws, data)
        finally:
            hub.disconnect(ws)
            log.info("client disconnected %s", remote)

    async def tick_loop() -> None:
        interval = cfg.dt
        while True:
            hub.tick_running()
            await hub.broadcast_running()
            await asyncio.sleep(interval)

    log.info(
        "MMOTD hub on ws://%s:%s (tick %s Hz)",
        host,
        port,
        cfg.tick_hz,
    )
    async with serve(handler, host, port):
        await tick_loop()


def main() -> None:
    parser = argparse.ArgumentParser(description="MMOTD multi-session game hub")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--config", type=Path, default=None)
    parser.add_argument(
        "--admin-password",
        default=os.environ.get("MMOTD_ADMIN_PASSWORD", DEFAULT_ADMIN_PASSWORD),
        help="Admin lobby password (env MMOTD_ADMIN_PASSWORD)",
    )
    parser.add_argument("-v", "--verbose", action="store_true")
    args = parser.parse_args()
    logging.basicConfig(
        level=logging.DEBUG if args.verbose else logging.INFO,
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
    )
    try:
        asyncio.run(
            run_server(args.host, args.port, args.config, args.admin_password)
        )
    except KeyboardInterrupt:
        log.info("shutdown")


if __name__ == "__main__":
    main()
