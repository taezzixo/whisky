"""사진 규격 맞추기 (2026-12-25 사용자 요청) — scripts/format-images.mjs 가 한 번 띄워 놓고 줄 단위로 부른다.

규격: 투명 배경에 병 하나만, 병 크기에 맞춰 여백 없이 자른다(3:4 여백·흰 배경 없음).
      WebP 높이 450px·1000px 두 가지, 원본이 작으면 키우지 않는다.
      배경 제거가 잘 안 되면 원래 배경을 살려 WebP로만 바꾼다.

입력(한 줄에 하나): {"src": "원본", "out": {"450": "...-450.webp", "1000": "...-1000.webp"}, "mode": "trim|cutout|plain"}
  trim   이미 배경을 지운 사진: 투명한 가장자리만 잘라 크기별로 저장
  cutout 배경 있는 사진: rembg(isnet)로 배경을 지우고 품질 검사, 통과 못 하면 plain 처럼 저장
  plain  배경을 살려 WebP로만 바꿈 (상자·뒷면·라벨 근접 사진 등)
출력(한 줄에 하나): {"ok": true, "mode": "cutout", "sizes": {"450": [w, h], "1000": [w, h]}, "metrics": {...}, "why": "..."}
"""
import contextlib
import json
import shutil
import sys

import numpy as np
from PIL import Image

HEIGHTS = (450, 1000)
_session = None


def session():
    global _session
    if _session is None:
        from rembg import new_session

        _session = new_session("isnet-general-use")
    return _session


def save_sizes(im: Image.Image, out: dict, src_bytes_ok: str | None = None) -> dict:
    """높이 450·1000 두 가지로 저장. 원본보다 크게 키우지 않는다."""
    sizes = {}
    for h in HEIGHTS:
        path = out[str(h)]
        if im.height <= h:
            if src_bytes_ok and h == max(HEIGHTS):
                shutil.copyfile(src_bytes_ok, path)  # 이미 규격에 맞는 WebP는 다시 압축하지 않는다
            else:
                im.save(path, "WEBP", quality=88, method=6)
            sizes[str(h)] = [im.width, im.height]
        else:
            r = im.resize((max(1, round(im.width * h / im.height)), h), Image.LANCZOS)
            r.save(path, "WEBP", quality=88, method=6)
            sizes[str(h)] = [r.width, r.height]
    return sizes


def trim(src: str, out: dict) -> dict:
    im = Image.open(src).convert("RGBA")
    a = np.array(im.getchannel("A"))
    bbox = Image.fromarray(((a > 20) * 255).astype(np.uint8)).getbbox()
    if not bbox:
        return {"ok": False, "why": "투명한 사진"}
    tight = bbox == (0, 0, im.width, im.height)
    if not tight:
        im = im.crop(bbox)
    same = tight and src.lower().endswith(".webp")
    return {"ok": True, "mode": "trim", "sizes": save_sizes(im, out, src if same else None)}


def cutout(src: str, out: dict) -> dict:
    import cv2
    from rembg import remove

    rgb = Image.open(src).convert("RGB")
    rgba = remove(
        rgb,
        session=session(),
        alpha_matting=True,
        alpha_matting_foreground_threshold=240,
        alpha_matting_background_threshold=15,
        alpha_matting_erode_size=8,
    )
    a = np.array(rgba.getchannel("A"))
    solid = (a > 128).astype(np.uint8)
    n, lab, stats, _ = cv2.connectedComponentsWithStats(solid, 8)
    if n <= 1:
        return plain(src, out, "병을 찾지 못함")
    areas = stats[1:, cv2.CC_STAT_AREA]
    main = 1 + int(np.argmax(areas))
    objects = int((areas > areas.max() * 0.05).sum())
    x, y, bw, bh = (int(v) for v in stats[main, :4])
    H, W = a.shape
    area = int(stats[main, cv2.CC_STAT_AREA])
    edges = sum([x <= 2, y <= 2, x + bw >= W - 2, y + bh >= H - 2])
    m = {
        "objects": objects,
        "edges": edges,
        "ratio": round(bw / bh, 3),
        "fill": round(area / (bw * bh), 3),
        "coverage": round(area / (W * H), 3),
        "srcH": bh,
    }
    why = []
    if objects != 1:
        why.append(f"덩어리 {objects}개")
    if edges >= 2:
        why.append("병이 사진 밖으로 잘림")
    if m["coverage"] > 0.85:
        why.append("배경이 거의 남음")
    if m["coverage"] < 0.03:
        why.append("병이 너무 작게 잡힘")
    if m["fill"] < 0.45:
        why.append(f"채움 {m['fill']}")
    if not (0.15 <= m["ratio"] <= 0.75):
        why.append(f"비율 {m['ratio']}")
    if why:
        res = plain(src, out, ", ".join(why))
        res["metrics"] = m
        return res
    keep = cv2.dilate((lab == main).astype(np.uint8), np.ones((9, 9), np.uint8)) > 0
    a = np.where(keep, a, 0).astype(np.uint8)
    rgba.putalpha(Image.fromarray(a))
    bbox = Image.fromarray(((a > 20) * 255).astype(np.uint8)).getbbox()
    rgba = rgba.crop(bbox)
    return {"ok": True, "mode": "cutout", "sizes": save_sizes(rgba, out), "metrics": m}


def plain(src: str, out: dict, why: str = "") -> dict:
    im = Image.open(src)
    im = im.convert("RGBA" if im.mode in ("RGBA", "LA", "P") else "RGB")
    return {"ok": True, "mode": "plain", "sizes": save_sizes(im, out), "why": why}


for line in sys.stdin:
    line = line.strip()
    if not line:
        continue
    try:
        job = json.loads(line)
        with contextlib.redirect_stdout(sys.stderr):  # 라이브러리 경고가 결과 줄을 깨지 않게
            fn = {"trim": trim, "cutout": cutout, "plain": plain}[job["mode"]]
            res = fn(job["src"], job["out"])
    except Exception as e:  # 한 장 실패가 전체를 멈추지 않게
        res = {"ok": False, "why": str(e)[:200]}
    print(json.dumps(res, ensure_ascii=False), file=sys.stdout, flush=True)
