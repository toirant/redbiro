"""Generate SYNTHETIC handwritten-style answer scripts for demos and tests.

These are computer-drawn with handwriting fonts on lined paper. They are NOT real student work and
are easier to read than real handwriting. Fonts are Google Fonts (OFL), installed locally.
Run: python3 scripts/make_samples.py
"""
import json, random
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageFilter

G = "/usr/share/fonts/truetype/sand-box/google/"
FONTS = {
    "kalam": G + "Kalam/Kalam-Regular.ttf",
    "patrick": G + "Patrick Hand/PatrickHand-Regular.ttf",
    "gochi": G + "Gochi Hand/GochiHand-Regular.ttf",
    "shadows": G + "Shadows Into Light/ShadowsIntoLight-Regular.ttf",
    "architects": G + "Architects Daughter/ArchitectsDaughter-Regular.ttf",
    "coming": G + "Coming Soon/ComingSoon-Regular.ttf",
    "nanum": G + "Nanum Pen Script/NanumPenScript-Regular.ttf",
    "justanother": G + "Just Another Hand/JustAnotherHand-Regular.ttf",
}
INK = [(28, 45, 140), (20, 20, 30), (35, 60, 150), (15, 30, 90)]

QUESTION = "Name the three states of matter and give one example of each."
GUIDE = ("1 mark for each correct state named: solid, liquid, gas (max 3).\n"
         "1 mark for each correct example that matches its state, e.g. solid: ice/stone/wood; liquid: water/oil/milk; gas: steam/air/oxygen (max 3).\n"
         "An example under the wrong state gets 0. 'Heat' or 'rain' are not states of matter.\n"
         "Ignore spelling mistakes if the meaning is clear.")
CHECKS = [
    "Names solid as a state of matter",
    "Names liquid as a state of matter",
    "Names gas as a state of matter",
    "Gives a correct solid example (ice, stone, wood, iron)",
    "Gives a correct liquid example (water, oil, milk, kerosene)",
    "Gives a correct gas example (steam, air, oxygen, cooking gas)",
]

SCRIPTS = [
    ("sample-1-amaka.png", "Amaka", "kalam", ["Solid - ice", "Liquid - water", "Gas - steam"], 6, "All three states with matching examples."),
    ("sample-2-tunde.png", "Tunde", "patrick", ["Solid e.g. stone.", "Liquid e.g. ice.", "Gas."], 4, "Ice is not a liquid example; no gas example."),
    ("sample-3-chidi.png", "Chidi", "gochi", ["The states are solid, water", "and heat. Example is rain"], 1, "Only 'solid' earns a mark."),
    ("sample-4-zainab.png", "Zainab", "architects", ["1. Solid - wood", "2. Liquid - milk", "3. Gas - oxygen"], 6, "Full marks."),
    ("sample-5-bolu.png", "Bolu", "shadows", ["solid - stone", "liquid - steam", "gas - air"], 5, "Steam is a gas, not a liquid example."),
    ("sample-6-ifeoma.png", "Ifeoma", "coming", ["Solid, liquid and gas."], 3, "States only, no examples."),
    ("sample-7-musa.png", "Musa", "nanum", ["Ice is a solid.", "Water is a liquid."], 4, "Gas missing entirely."),
    ("sample-8-ngozi.png", "Ngozi", "justanother", ["Solid - iron", "Liquid - kerosine", "Gas - cooking gas"], 6, "Local examples; spelling of kerosene ignored."),
]

def draw(path, name, font_key, lines, seed):
    rnd = random.Random(seed)
    W, H = 1024, 731
    img = Image.new("RGB", (W, H), (236, 233, 226))
    paper = Image.new("RGB", (W - 20, H - 16), (250, 248, 242))
    d = ImageDraw.Draw(paper)
    for y in range(128, H, 58):
        d.line([(0, y + rnd.randint(-2, 2)), (W, y + rnd.randint(-3, 3))], fill=(160, 190, 225), width=2)
    d.line([(78, 0), (80, H)], fill=(230, 140, 140), width=2)
    small = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 13)
    d.text((92, 24), "SYNTHETIC SAMPLE - computer-generated, not a real student", fill=(110, 110, 110), font=small)
    size = {"nanum": 58, "justanother": 60, "shadows": 42, "architects": 34, "coming": 34}.get(font_key, 40)
    f = ImageFont.truetype(FONTS[font_key], size)
    ink = rnd.choice(INK)
    y = 84
    for i, text in enumerate([f"Name: {name}  (Q3)"] + lines):
        x = 98 + rnd.randint(-8, 14)
        d.text((x, y + rnd.randint(-4, 3)), text, fill=ink, font=f)
        y += 58 if i else 70
    paper = paper.rotate(rnd.uniform(-1.6, 1.6), resample=Image.BICUBIC, fillcolor=(236, 233, 226))
    img.paste(paper, (10, 8))
    img = img.filter(ImageFilter.GaussianBlur(0.4))
    img.save(path, optimize=True)

def main():
    out = Path(__file__).resolve().parent.parent / "public" / "samples"
    out.mkdir(parents=True, exist_ok=True)
    meta = {"note": "Synthetic, computer-generated scripts. Not real students.", "question": QUESTION, "guide": GUIDE, "max": 6, "checks": CHECKS, "scripts": []}
    for i, (file, name, font, lines, expected, why) in enumerate(SCRIPTS):
        draw(out / file, name, font, lines, seed=100 + i)
        meta["scripts"].append({"file": file, "text": "\n".join([f"Name: {name} (Q3)"] + lines), "expected": expected, "why": why})
    (out / "samples.json").write_text(json.dumps(meta, indent=2) + "\n")
    print("wrote", len(SCRIPTS), "samples to", out)

if __name__ == "__main__":
    main()
