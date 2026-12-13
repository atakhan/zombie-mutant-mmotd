from __future__ import annotations

import heapq
from collections.abc import Mapping, Sequence


def shortest_path(
    adjacency: Mapping[str, Sequence[str]],
    start: str,
    goal: str,
    positions: Mapping[str, tuple[float, float]],
) -> list[str] | None:
    """Dijkstra on undirected graph using Euclidean edge lengths."""
    if start not in adjacency or goal not in adjacency:
        return None
    if start == goal:
        return [start]

    dist: dict[str, float] = {start: 0.0}
    prev: dict[str, str | None] = {start: None}
    heap: list[tuple[float, str]] = [(0.0, start)]

    while heap:
        cost, node = heapq.heappop(heap)
        if cost > dist.get(node, float("inf")):
            continue
        if node == goal:
            break
        px, py = positions[node]
        for neigh in adjacency[node]:
            nx, ny = positions[neigh]
            edge = ((nx - px) ** 2 + (ny - py) ** 2) ** 0.5
            new_cost = cost + edge
            if new_cost < dist.get(neigh, float("inf")):
                dist[neigh] = new_cost
                prev[neigh] = node
                heapq.heappush(heap, (new_cost, neigh))

    if goal not in prev and goal != start:
        return None

    path: list[str] = []
    cur: str | None = goal
    while cur is not None:
        path.append(cur)
        cur = prev.get(cur)
    path.reverse()
    if path[0] != start:
        return None
    return path


def polyline_from_nodes(
    node_ids: Sequence[str],
    positions: Mapping[str, tuple[float, float]],
) -> list[tuple[float, float]]:
    return [positions[nid] for nid in node_ids]


def advance_along_polyline(
    points: Sequence[tuple[float, float]],
    distance: float,
) -> tuple[float, float, float, bool]:
    """
    Walk `distance` along polyline from start.
    Returns (x, y, traveled_or_capped, reached_end).
    """
    if not points:
        return 0.0, 0.0, 0.0, True
    if len(points) == 1:
        x, y = points[0]
        return x, y, 0.0, True

    remaining = distance
    traveled = 0.0
    for i in range(len(points) - 1):
        x0, y0 = points[i]
        x1, y1 = points[i + 1]
        seg_len = ((x1 - x0) ** 2 + (y1 - y0) ** 2) ** 0.5
        if seg_len <= 1e-9:
            continue
        if remaining <= seg_len:
            t = remaining / seg_len
            return (
                x0 + (x1 - x0) * t,
                y0 + (y1 - y0) * t,
                traveled + remaining,
                False,
            )
        remaining -= seg_len
        traveled += seg_len

    x, y = points[-1]
    return x, y, traveled, True
