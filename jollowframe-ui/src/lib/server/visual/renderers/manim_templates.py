"""
Reusable Manim scene templates for Teeny Tiny Rabbit Holes.

These templates accept JSON parameters via the MANIM_SHOT_PARAMS environment
variable or default cleanly, so the LLM only chooses templateId + parameters
and never generates arbitrary Python scripts per shot.
"""

import json
import os
from manim import (
    Scene,
    Text,
    Circle,
    Dot,
    Line,
    Rectangle,
    Arrow,
    VGroup,
    FadeIn,
    Create,
    GrowFromCenter,
    config,
)


def _load_params():
    path = os.environ.get("MANIM_SHOT_PARAMS", "")
    if path and os.path.exists(path):
        with open(path, "r", encoding="utf-8") as f:
            return json.load(f)
    return {
        "title": "Illustrative Diagram",
        "eyebrow": "EXPLAINER",
        "label": "Illustrative visualization",
        "accentHex": "#f59e0b",
        "secondaryHex": "#38bdf8",
        "bgHex": "#0f172a",
        "inkHex": "#f8fafc",
        "duration": 3.5,
    }


def _header(p):
    eyebrow = Text(str(p.get("eyebrow", "")).upper()[:28], font_size=28, color=p.get("accentHex", "#f59e0b"))
    title = Text(str(p.get("title", ""))[:36], font_size=44, color=p.get("inkHex", "#f8fafc"))
    group = VGroup(eyebrow, title).arrange(direction=[0, -1, 0], buff=0.25)
    group.to_edge([0, 1, 0], buff=1.1)
    return group


def _illustrative_tag(p):
    tag = Text(str(p.get("label", "Illustrative diagram"))[:34], font_size=22, color=p.get("secondaryHex", "#38bdf8"))
    tag.to_edge([0, -1, 0], buff=2.1)
    return tag


class MapMarkerScene(Scene):
    def construct(self):
        p = _load_params()
        config.background_color = p.get("bgHex", "#0f172a")
        header = _header(p)
        ring = Circle(radius=2.1, color=p.get("secondaryHex", "#38bdf8"), stroke_width=4)
        pin = Dot(color=p.get("accentHex", "#f59e0b"), radius=0.18)
        pulse = Circle(radius=0.5, color=p.get("accentHex", "#f59e0b"), stroke_width=3)
        tag = _illustrative_tag(p)
        self.play(FadeIn(header), Create(ring), FadeIn(tag), run_time=0.8)
        self.play(GrowFromCenter(pin), Create(pulse), run_time=0.7)
        self.wait(max(0.5, float(p.get("duration", 3.5)) - 1.5))


class CrossSectionScene(Scene):
    def construct(self):
        p = _load_params()
        config.background_color = p.get("bgHex", "#0f172a")
        header = _header(p)
        top_line = Line([-3.0, 0.4, 0], [3.0, 0.4, 0], color=p.get("secondaryHex", "#38bdf8"), stroke_width=5)
        bowl = Rectangle(width=5.6, height=1.8, color=p.get("accentHex", "#f59e0b"), stroke_width=4).shift([0, -0.8, 0])
        arrow = Arrow([0, 1.4, 0], [0, 0.0, 0], color=p.get("accentHex", "#f59e0b"))
        tag = _illustrative_tag(p)
        self.play(FadeIn(header), Create(top_line), Create(bowl), FadeIn(tag), run_time=0.9)
        self.play(Create(arrow), run_time=0.6)
        self.wait(max(0.5, float(p.get("duration", 3.5)) - 1.5))


class TimelineScene(Scene):
    def construct(self):
        p = _load_params()
        config.background_color = p.get("bgHex", "#0f172a")
        header = _header(p)
        axis = Line([-3.2, 0, 0], [3.2, 0, 0], color=p.get("inkHex", "#f8fafc"), stroke_width=4)
        dots = VGroup(*[Dot([x, 0, 0], color=p.get("accentHex", "#f59e0b"), radius=0.14) for x in (-2.4, 0, 2.4)])
        tag = _illustrative_tag(p)
        self.play(FadeIn(header), Create(axis), FadeIn(tag), run_time=0.8)
        self.play(FadeIn(dots, lag_ratio=0.3), run_time=0.8)
        self.wait(max(0.5, float(p.get("duration", 3.5)) - 1.6))


class StatsBarScene(Scene):
    def construct(self):
        p = _load_params()
        config.background_color = p.get("bgHex", "#0f172a")
        header = _header(p)
        bars = VGroup(
            Rectangle(width=0.9, height=1.4, color=p.get("secondaryHex", "#38bdf8"), fill_opacity=0.8),
            Rectangle(width=0.9, height=2.6, color=p.get("accentHex", "#f59e0b"), fill_opacity=0.9),
            Rectangle(width=0.9, height=1.9, color=p.get("secondaryHex", "#38bdf8"), fill_opacity=0.8),
        ).arrange(direction=[1, 0, 0], buff=0.6, aligned_edge=[0, -1, 0]).shift([0, -0.5, 0])
        tag = _illustrative_tag(p)
        self.play(FadeIn(header), FadeIn(tag), run_time=0.6)
        self.play(GrowFromCenter(bars), run_time=0.9)
        self.wait(max(0.5, float(p.get("duration", 3.5)) - 1.5))
