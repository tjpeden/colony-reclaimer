"""
Colony Reclaimer — Headless Blender 5.x Hard-Surface Sci-Fi Asset Generator

Generates all 13 multi-material `.glb` assets directly into `src/assets/models/`:
  Bricks:   hull_brick, glass_brick, conduit_brick, gold_brick
  Hero:     mag_glove, drone, launcher, reclaimer, extractor
  Wreckage: hull_wreck, silica_cluster, copper_coil, reactor_pod

Run via:
  /Applications/Blender.app/Contents/MacOS/Blender --background --python scripts/generate_assets.py
"""

import math
import os
import bpy
import bmesh
from mathutils import Vector, Euler

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
OUT_DIR = os.path.normpath(os.path.join(SCRIPT_DIR, "..", "src", "assets", "models"))
os.makedirs(OUT_DIR, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_mat(
    name: str,
    color=(0.5, 0.5, 0.5, 1.0),
    metallic=0.5,
    roughness=0.4,
    emission=(0.0, 0.0, 0.0, 1.0),
    emission_strength=0.0,
    alpha=1.0,
):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = color
        bsdf.inputs["Metallic"].default_value = metallic
        bsdf.inputs["Roughness"].default_value = roughness
        if "Alpha" in bsdf.inputs:
            bsdf.inputs["Alpha"].default_value = alpha
        if "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = emission
        if "Emission Strength" in bsdf.inputs:
            bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def add_box(name, size, loc=(0, 0, 0), rot=(0, 0, 0), bevel=0.0, segments=2, mat=None):
    mesh = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)

    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=Vector(size), verts=bm.verts)
    if bevel > 0.0:
        bmesh.ops.bevel(
            bm,
            geom=list(bm.edges),
            offset=bevel,
            offset_type="OFFSET",
            segments=segments,
            profile=0.5,
            affect="EDGES",
        )
    bm.to_mesh(mesh)
    bm.free()

    obj.location = Vector(loc)
    obj.rotation_euler = Euler(rot)
    if mat:
        obj.data.materials.append(mat)
    return obj


def add_cyl(name, radius, depth, segments=12, loc=(0, 0, 0), rot=(0, 0, 0), radius2=None, mat=None):
    mesh = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)

    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        cap_tris=False,
        segments=segments,
        radius1=radius,
        radius2=radius if radius2 is None else radius2,
        depth=depth,
    )
    bm.to_mesh(mesh)
    bm.free()

    obj.location = Vector(loc)
    obj.rotation_euler = Euler(rot)
    if mat:
        obj.data.materials.append(mat)
    return obj


def add_torus(name, major_r, minor_r, major_seg=20, minor_seg=8, loc=(0, 0, 0), rot=(0, 0, 0), mat=None):
    bpy.ops.mesh.primitive_torus_add(
        major_radius=major_r,
        minor_radius=minor_r,
        major_segments=major_seg,
        minor_segments=minor_seg,
        location=loc,
        rotation=rot,
    )
    obj = bpy.context.active_object
    obj.name = name
    if mat:
        obj.data.materials.append(mat)
    return obj


def add_ico(name, radius, subdiv=1, loc=(0, 0, 0), scale=(1, 1, 1), rot=(0, 0, 0), mat=None):
    mesh = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)

    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=radius)
    bmesh.ops.scale(bm, vec=Vector(scale), verts=bm.verts)
    bm.to_mesh(mesh)
    bm.free()

    obj.location = Vector(loc)
    obj.rotation_euler = Euler(rot)
    if mat:
        obj.data.materials.append(mat)
    return obj


def export_glb(filename: str):
    bpy.ops.object.select_all(action="SELECT")
    path = os.path.join(OUT_DIR, filename)
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_yup=True,
        export_materials="EXPORT",
    )
    print(f"[generate_assets] Exported {path}")


# ============================================================================
# 1. MODULAR BRICKS  (Blender Z-up: 0.68 x 0.68 x 0.44 -> Three.js 0.68 x 0.44 x 0.68)
# ============================================================================

def build_hull_brick():
    clear_scene()
    slate = make_mat("HullSlate", (0.48, 0.56, 0.67, 1.0), metallic=0.72, roughness=0.38)
    dark = make_mat("HullDarkFrame", (0.14, 0.18, 0.25, 1.0), metallic=0.82, roughness=0.45)
    rivet = make_mat("HullRivet", (0.72, 0.79, 0.88, 1.0), metallic=0.9, roughness=0.25)
    glow = make_mat("HullAccent", (0.18, 0.85, 0.82, 1.0), metallic=0.2, roughness=0.2,
                    emission=(0.15, 0.85, 0.85, 1.0), emission_strength=1.4)

    # Recessed dark inner core
    add_box("Core", (0.62, 0.62, 0.39), bevel=0.02, mat=dark)
    # Top & bottom beveled armor caps
    add_box("TopPlate", (0.64, 0.64, 0.08), loc=(0, 0, 0.18), bevel=0.02, mat=slate)
    add_box("BotPlate", (0.64, 0.64, 0.08), loc=(0, 0, -0.18), bevel=0.02, mat=slate)
    # 4 side armor panels (creating recessed perimeter seam)
    add_box("PanelPX", (0.06, 0.52, 0.28), loc=(0.31, 0, 0), bevel=0.015, mat=slate)
    add_box("PanelNX", (0.06, 0.52, 0.28), loc=(-0.31, 0, 0), bevel=0.015, mat=slate)
    add_box("PanelPY", (0.52, 0.06, 0.28), loc=(0, 0.31, 0), bevel=0.015, mat=slate)
    add_box("PanelNY", (0.52, 0.06, 0.28), loc=(0, -0.31, 0), bevel=0.015, mat=slate)
    # 4 corner titanium bumpers + subtle glowing alignment pip
    for sx in (-1, 1):
        for sy in (-1, 1):
            add_box(f"Corner_{sx}_{sy}", (0.11, 0.11, 0.43), loc=(sx * 0.285, sy * 0.285, 0), bevel=0.02, mat=dark)
            add_cyl(f"RivetT_{sx}_{sy}", 0.025, 0.03, segments=6, loc=(sx * 0.23, sy * 0.23, 0.225), mat=rivet)
            add_box(f"Pip_{sx}_{sy}", (0.035, 0.035, 0.14), loc=(sx * 0.325, sy * 0.325, 0), mat=glow)

    export_glb("hull_brick.glb")


def build_glass_brick():
    clear_scene()
    frame = make_mat("GlassFrame", (0.11, 0.16, 0.24, 1.0), metallic=0.85, roughness=0.32)
    glass = make_mat("ArmoredGlass", (0.22, 0.78, 0.98, 1.0), metallic=0.15, roughness=0.08,
                     emission=(0.12, 0.68, 0.95, 1.0), emission_strength=1.05, alpha=0.78)
    trim = make_mat("GlassTrim", (0.38, 0.9, 1.0, 1.0), metallic=0.2, roughness=0.15,
                    emission=(0.25, 0.85, 1.0, 1.0), emission_strength=1.8)

    # Outer beveled frame rails (4 vertical posts + 8 horizontal edge bars)
    for sx in (-1, 1):
        for sy in (-1, 1):
            add_box(f"Post_{sx}_{sy}", (0.09, 0.09, 0.44), loc=(sx * 0.295, sy * 0.295, 0), bevel=0.015, mat=frame)
    for sz in (-1, 1):
        for s in (-1, 1):
            add_box(f"RailX_{sz}_{s}", (0.64, 0.08, 0.08), loc=(0, s * 0.30, sz * 0.18), bevel=0.014, mat=frame)
            add_box(f"RailY_{sz}_{s}", (0.08, 0.64, 0.08), loc=(s * 0.30, 0, sz * 0.18), bevel=0.014, mat=frame)
    # Recessed translucent armored cyan glass core
    add_box("GlassCore", (0.58, 0.58, 0.36), bevel=0.02, mat=glass)
    # Delicate glowing inner equator ring
    add_box("GlowBand", (0.60, 0.60, 0.025), loc=(0, 0, 0), mat=trim)

    export_glb("glass_brick.glb")


def build_conduit_brick():
    clear_scene()
    casing = make_mat("ConduitCasing", (0.16, 0.18, 0.23, 1.0), metallic=0.84, roughness=0.38)
    copper = make_mat("CopperCoil", (0.88, 0.40, 0.14, 1.0), metallic=0.92, roughness=0.24)
    plasma = make_mat("CopperGlow", (1.0, 0.48, 0.12, 1.0), metallic=0.2, roughness=0.2,
                      emission=(1.0, 0.45, 0.08, 1.0), emission_strength=2.2)

    # Heavy top & bottom induction end-caps
    add_box("CapTop", (0.66, 0.66, 0.09), loc=(0, 0, 0.175), bevel=0.02, mat=casing)
    add_box("CapBot", (0.66, 0.66, 0.09), loc=(0, 0, -0.175), bevel=0.02, mat=casing)
    # 4 armored corner cage struts
    for sx in (-1, 1):
        for sy in (-1, 1):
            add_box(f"Cage_{sx}_{sy}", (0.1, 0.1, 0.42), loc=(sx * 0.28, sy * 0.28, 0), bevel=0.018, mat=casing)
    # Central glowing energy conduit column
    add_cyl("EnergyColumn", 0.17, 0.34, segments=12, mat=plasma)
    # 3 heavy metallic copper coil rings wrapped around the glowing core
    for z in (-0.095, 0.0, 0.095):
        add_torus(f"Coil_{z}", 0.22, 0.042, major_seg=18, minor_seg=8, loc=(0, 0, z), mat=copper)

    export_glb("conduit_brick.glb")


def build_gold_brick():
    clear_scene()
    obsidian = make_mat("GoldBase", (0.12, 0.14, 0.20, 1.0), metallic=0.82, roughness=0.3)
    gold = make_mat("BrushedGold", (0.96, 0.74, 0.18, 1.0), metallic=0.96, roughness=0.18)
    solar = make_mat("GoldInlay", (1.0, 0.88, 0.35, 1.0), metallic=0.3, roughness=0.15,
                     emission=(1.0, 0.78, 0.18, 1.0), emission_strength=2.0)

    # Dark stepped architectural core
    add_box("ObsidianCore", (0.60, 0.60, 0.38), bevel=0.02, mat=obsidian)
    # Gleaming gold crown moldings (top & bottom)
    add_box("CrownTop", (0.67, 0.67, 0.09), loc=(0, 0, 0.175), bevel=0.022, mat=gold)
    add_box("CrownBot", (0.67, 0.67, 0.09), loc=(0, 0, -0.175), bevel=0.022, mat=gold)
    # 4 ornate gold corner pillars
    for sx in (-1, 1):
        for sy in (-1, 1):
            add_box(f"GoldPillar_{sx}_{sy}", (0.12, 0.12, 0.43), loc=(sx * 0.275, sy * 0.275, 0), bevel=0.02, mat=gold)
    # Embossed glowing solar medallions on all 4 sides
    for loc, rot in [
        ((0.31, 0, 0), (0, math.pi / 2, 0)),
        ((-0.31, 0, 0), (0, math.pi / 2, 0)),
        ((0, 0.31, 0), (math.pi / 2, 0, 0)),
        ((0, -0.31, 0), (math.pi / 2, 0, 0)),
    ]:
        add_cyl("MedallionRim", 0.11, 0.04, segments=6, loc=loc, rot=rot, mat=gold)
        add_cyl("MedallionCore", 0.065, 0.055, segments=6, loc=loc, rot=rot, mat=solar)

    export_glb("gold_brick.glb")


# ============================================================================
# 2. FIRST-PERSON MAG-GLOVE  (Points along +Y in Blender -> -Z forward in Three.js)
# ============================================================================

def build_mag_glove():
    clear_scene()
    armor = make_mat("GloveArmor", (0.32, 0.39, 0.50, 1.0), metallic=0.78, roughness=0.32)
    dark = make_mat("GloveDark", (0.11, 0.14, 0.20, 1.0), metallic=0.7, roughness=0.45)
    copper = make_mat("GloveCopper", (0.85, 0.42, 0.16, 1.0), metallic=0.9, roughness=0.25)
    core_mat = make_mat("GloveCoreMat", (0.22, 0.78, 1.0, 1.0), metallic=0.2, roughness=0.15,
                        emission=(0.15, 0.75, 1.0, 1.0), emission_strength=2.2)

    # Forearm gauntlet sleeve
    add_cyl("Sleeve", 0.072, 0.28, segments=10, loc=(0, -0.10, 0), rot=(math.pi / 2, 0, 0), radius2=0.058, mat=dark)
    add_box("DorsalPlate", (0.11, 0.24, 0.05), loc=(0, -0.05, 0.055), bevel=0.012, mat=armor)
    # Wrist copper coil collar
    add_torus("WristCoil", 0.068, 0.012, major_seg=18, minor_seg=8, loc=(0, 0.02, 0), rot=(math.pi / 2, 0, 0), mat=copper)
    # Forward emitter chassis
    add_box("EmitterBody", (0.13, 0.16, 0.095), loc=(0, 0.08, 0.01), bevel=0.016, mat=armor)
    # 3 magnetic focusing prongs extending forward (+Y)
    for angle in (math.pi / 6, 5 * math.pi / 6, -math.pi / 2):
        px = math.cos(angle) * 0.068
        pz = math.sin(angle) * 0.068 + 0.015
        add_box(f"Prong_{angle:.1f}", (0.026, 0.13, 0.026), loc=(px, 0.17, pz), bevel=0.005, mat=dark)
        add_box(f"ProngTip_{angle:.1f}", (0.018, 0.035, 0.018), loc=(px * 0.9, 0.225, pz), mat=copper)
    # Named animated parts read by PlayerController!
    add_ico("EmitterCore", 0.04, subdiv=1, loc=(0, 0.19, 0.015), mat=core_mat)
    add_torus("EnergyRing", 0.078, 0.01, major_seg=24, minor_seg=8, loc=(0, 0.175, 0.015), rot=(math.pi / 2, 0, 0), mat=core_mat)

    export_glb("mag_glove.glb")


# ============================================================================
# 3. HERO PROPS: DRONE, MASS LAUNCHER, RECLAIMER
# ============================================================================

def build_drone():
    clear_scene()
    hull = make_mat("DroneHull", (0.85, 0.89, 0.94, 1.0), metallic=0.65, roughness=0.25)
    dark = make_mat("DroneDark", (0.14, 0.17, 0.24, 1.0), metallic=0.8, roughness=0.4)
    accent = make_mat("DroneAccent", (0.18, 0.88, 0.82, 1.0), metallic=0.2, roughness=0.2,
                      emission=(0.15, 0.88, 0.82, 1.0), emission_strength=2.2)

    # Main sleek beveled saucer/pod fuselage
    add_ico("Fuselage", 0.40, subdiv=2, scale=(1.1, 1.25, 0.58), mat=hull)
    add_box("DorsalFin", (0.12, 0.42, 0.18), loc=(0, 0.08, 0.22), bevel=0.025, mat=dark)
    # Glowing accent ring & front optical sensor (front = -Y in Blender -> +Z in Three.js)
    add_torus("AccentRing", 0.47, 0.038, major_seg=24, minor_seg=8, loc=(0, 0, 0.02), mat=accent)
    add_cyl("VisorFrame", 0.15, 0.14, segments=12, loc=(0, -0.42, 0.02), rot=(math.pi / 2, 0, 0), mat=dark)
    add_ico("AccentEye", 0.11, subdiv=2, loc=(0, -0.47, 0.02), mat=accent)
    # 4 ducted quad-thruster arms
    for sx in (-1, 1):
        for sy in (-1, 1):
            ang = math.atan2(sy, sx)
            add_box(f"Arm_{sx}_{sy}", (0.34, 0.07, 0.06), loc=(sx * 0.36, sy * 0.32, 0.05), rot=(0, 0, ang), bevel=0.01, mat=dark)
            add_torus(f"Shroud_{sx}_{sy}", 0.16, 0.03, major_seg=16, minor_seg=8, loc=(sx * 0.52, sy * 0.46, 0.05), mat=hull)
            add_cyl(f"Rotor_{sx}_{sy}", 0.13, 0.02, segments=8, loc=(sx * 0.52, sy * 0.46, 0.05), mat=accent)
    # Underslung magnetic grapple claws
    for sx in (-1, 1):
        add_box(f"Claw_{sx}", (0.06, 0.16, 0.24), loc=(sx * 0.22, 0, -0.26), rot=(0, sx * 0.25, 0), bevel=0.01, mat=dark)

    export_glb("drone.glb")


def build_launcher():
    clear_scene()
    # Turret mounted on LauncherManager's turretPivot; barrel points along -Y (Three.js +Z) angled up!
    steel = make_mat("LauncherSteel", (0.34, 0.40, 0.50, 1.0), metallic=0.78, roughness=0.32)
    dark = make_mat("LauncherDark", (0.12, 0.16, 0.22, 1.0), metallic=0.82, roughness=0.42)
    glow = make_mat("LauncherGlow", (0.25, 0.85, 1.0, 1.0), metallic=0.2, roughness=0.15,
                    emission=(0.2, 0.82, 1.0, 1.0), emission_strength=2.3)

    # Swivel yoke & breech
    add_box("YokeBase", (0.95, 0.85, 0.32), loc=(0, 0, 0.16), bevel=0.04, mat=dark)
    add_box("Breech", (0.68, 0.72, 0.55), loc=(0, 0.18, 0.52), bevel=0.04, mat=steel)

    # Angled twin electromagnetic accelerator rails (tilted upward toward -Y)
    tilt = 0.58  # ~33 deg up toward -Y in Blender (R_x(-tilt) maps -Y -> (0, -cos, +sin))
    for sx in (-1, 1):
        add_box(f"Rail_{sx}", (0.14, 2.05, 0.24), loc=(sx * 0.28, -0.55, 0.79), rot=(-tilt, 0, 0), bevel=0.025, mat=steel)
        add_box(f"CapPod_{sx}", (0.16, 0.65, 0.28), loc=(sx * 0.44, -0.05, 0.52), rot=(-tilt, 0, 0), bevel=0.03, mat=dark)
    # 4 glowing magnetic accelerator rings along the barrel (torus axis +Z -> (0, -cos, +sin) via R_x(pi/2 - tilt))
    for d in (0.1, 0.6, 1.1, 1.55):
        ry = -0.05 - math.cos(tilt) * d
        rz = 0.46 + math.sin(tilt) * d
        add_torus(f"AccelRing_{d:.1f}", 0.38, 0.045, major_seg=20, minor_seg=8, loc=(0, ry, rz), rot=(math.pi / 2 - tilt, 0, 0), mat=glow)

    export_glb("launcher.glb")


def build_reclaimer():
    clear_scene()
    steel = make_mat("RecSteel", (0.34, 0.41, 0.52, 1.0), metallic=0.75, roughness=0.36)
    dark = make_mat("RecDark", (0.13, 0.17, 0.24, 1.0), metallic=0.8, roughness=0.45)
    hazard = make_mat("RecHazard", (0.95, 0.64, 0.12, 1.0), metallic=0.4, roughness=0.4)
    accent = make_mat("RecAccent", (0.96, 0.62, 0.12, 1.0), metallic=0.2, roughness=0.2,
                      emission=(0.95, 0.55, 0.08, 1.0), emission_strength=1.9)

    # Heavy beveled main foundry chassis (matches MachineManager coords: center 0,0, ground Z=0)
    add_box("ChassisMain", (2.35, 1.75, 1.38), loc=(0, 0, 0.72), bevel=0.08, mat=steel)
    add_box("BasePlinth", (2.55, 1.95, 0.22), loc=(0, 0, 0.11), bevel=0.04, mat=dark)
    # Side cooling radiator fins
    for sy in (-1, 1):
        for ix in (-0.7, -0.25, 0.2, 0.65):
            add_box(f"Fin_{sy}_{ix}", (0.22, 0.14, 0.85), loc=(ix, sy * 0.90, 0.78), bevel=0.02, mat=dark)
        add_box(f"HazardBar_{sy}", (2.25, 0.08, 0.12), loc=(0, sy * 0.92, 0.26), bevel=0.015, mat=hazard)
    # Protective top core cradle arches (around the spinning core at Z=1.95)
    for sx in (-1, 1):
        add_box(f"ArchPost_{sx}", (0.18, 0.22, 0.75), loc=(sx * 0.82, 0, 1.75), bevel=0.025, mat=dark)
    add_torus("AccentCoreRing", 0.72, 0.06, major_seg=20, minor_seg=8, loc=(0, 0, 1.46), mat=accent)

    # Sculpted hexagonal intake hopper funnel on -X (x = -1.35)
    add_cyl("HopperFunnel", 0.50, 0.95, segments=6, loc=(-1.35, 0, 1.12), radius2=0.88, mat=dark)
    add_cyl("HopperSupport", 0.36, 0.68, segments=6, loc=(-1.35, 0, 0.34), mat=steel)
    add_torus("AccentHopperRim", 0.86, 0.075, major_seg=12, minor_seg=8, loc=(-1.35, 0, 1.60), mat=accent)

    # Output conveyor tray on +X (x = +2.1)
    add_box("TrayDeck", (2.15, 1.75, 0.22), loc=(2.1, 0, 0.12), bevel=0.03, mat=dark)
    for sy in (-1, 1):
        add_box(f"AccentTrayRail_{sy}", (2.1, 0.08, 0.10), loc=(2.1, sy * 0.86, 0.26), bevel=0.015, mat=accent)

    export_glb("reclaimer.glb")


# ============================================================================
# 4. WRECKAGE & ORE CLUSTERS  (~1.3m - 1.5m across, centered at 0,0,0)
# ============================================================================

def build_hull_wreck():
    clear_scene()
    rust = make_mat("WreckRust", (0.58, 0.33, 0.18, 1.0), metallic=0.65, roughness=0.68)
    steel = make_mat("WreckSteel", (0.24, 0.28, 0.35, 1.0), metallic=0.82, roughness=0.52)
    ember = make_mat("WreckEmber", (0.95, 0.42, 0.12, 1.0), metallic=0.3, roughness=0.4,
                     emission=(0.85, 0.30, 0.05, 1.0), emission_strength=0.9)

    # Twisted hull bulkhead slab + snapped steel girders
    add_box("Slab1", (1.35, 0.95, 0.32), loc=(0, 0, -0.08), rot=(0.18, -0.24, 0.3), bevel=0.04, mat=rust)
    add_box("Slab2", (0.92, 0.72, 0.26), loc=(0.25, -0.2, 0.22), rot=(-0.45, 0.38, -0.4), bevel=0.03, mat=steel)
    add_box("Girder1", (1.55, 0.16, 0.16), loc=(-0.1, 0.22, 0.18), rot=(0.2, 0.42, 0.65), bevel=0.02, mat=steel)
    add_box("Girder2", (1.15, 0.14, 0.14), loc=(0.22, 0.15, -0.1), rot=(-0.5, -0.25, -0.5), bevel=0.02, mat=rust)
    add_box("SparkCore", (0.35, 0.25, 0.18), loc=(0.05, 0.05, 0.14), rot=(0.3, 0.2, 0.5), mat=ember)

    export_glb("hull_wreck.glb")


def build_silica_cluster():
    clear_scene()
    basalt = make_mat("LunarBasalt", (0.20, 0.24, 0.32, 1.0), metallic=0.1, roughness=0.9)
    crystal = make_mat("SilicaCrystal", (0.32, 0.88, 1.0, 1.0), metallic=0.15, roughness=0.1,
                       emission=(0.14, 0.72, 0.96, 1.0), emission_strength=1.55, alpha=0.86)

    # Basalt rock base
    add_ico("RockBase", 0.58, subdiv=1, loc=(0, 0, -0.22), scale=(1.25, 1.1, 0.62), mat=basalt)
    # 6 angled crystalline spires erupting upward
    spires = [
        ((0.0, 0.0, 0.28), (0.08, -0.1, 0.2), 0.24, 1.25),
        ((0.32, 0.18, 0.16), (0.35, 0.45, 0.8), 0.19, 0.98),
        ((-0.34, 0.14, 0.14), (0.4, -0.48, 1.5), 0.20, 0.92),
        ((0.12, -0.35, 0.12), (-0.52, 0.22, 2.1), 0.18, 0.88),
        ((-0.22, -0.28, 0.08), (-0.42, -0.38, 0.4), 0.15, 0.72),
        ((0.38, -0.14, 0.04), (-0.25, 0.65, 1.1), 0.14, 0.68),
    ]
    for i, (loc, rot, rad, h) in enumerate(spires):
        add_cyl(f"Spire_{i}", rad, h, segments=5, loc=loc, rot=rot, radius2=0.015, mat=crystal)

    export_glb("silica_cluster.glb")


def build_copper_coil():
    clear_scene()
    frame = make_mat("CoilFrame", (0.16, 0.19, 0.25, 1.0), metallic=0.82, roughness=0.45)
    copper = make_mat("RawCopper", (0.88, 0.42, 0.18, 1.0), metallic=0.92, roughness=0.26)
    glow = make_mat("CopperSpark", (1.0, 0.50, 0.15, 1.0), metallic=0.2, roughness=0.2,
                    emission=(1.0, 0.42, 0.10, 1.0), emission_strength=1.8)

    # Burnt junction hub + tangled copper induction coils
    add_box("JunctionCore", (0.62, 0.56, 0.48), rot=(0.2, -0.15, 0.4), bevel=0.04, mat=frame)
    add_torus("CoilA", 0.46, 0.11, major_seg=20, minor_seg=8, loc=(0.05, 0.0, 0.05), rot=(0.55, 0.35, 0.2), mat=copper)
    add_torus("CoilB", 0.42, 0.095, major_seg=20, minor_seg=8, loc=(-0.12, 0.14, -0.05), rot=(-0.7, 0.6, 0.4), mat=copper)
    add_torus("CoilC", 0.36, 0.08, major_seg=18, minor_seg=8, loc=(0.18, -0.16, 0.18), rot=(1.1, -0.4, 0.7), mat=glow)

    export_glb("copper_coil.glb")


def build_reactor_pod():
    clear_scene()
    shell = make_mat("ReactorShell", (0.14, 0.16, 0.22, 1.0), metallic=0.85, roughness=0.35)
    gold = make_mat("ReactorGold", (0.96, 0.74, 0.18, 1.0), metallic=0.94, roughness=0.2)
    core = make_mat("ReactorCoreGlow", (1.0, 0.88, 0.25, 1.0), metallic=0.2, roughness=0.1,
                    emission=(1.0, 0.78, 0.12, 1.0), emission_strength=2.6)

    # Brilliant golden core orb inside cracked containment shell
    add_ico("CoreOrb", 0.42, subdiv=1, mat=core)
    # Top & bottom hexagonal gold containment caps
    add_cyl("CapTop", 0.54, 0.18, segments=6, loc=(0, 0, 0.44), mat=gold)
    add_cyl("CapBot", 0.54, 0.18, segments=6, loc=(0, 0, -0.44), mat=gold)
    # 5 cracked dark armor fins splayed slightly outward
    for i in range(5):
        ang = (i / 5.0) * math.pi * 2.0
        tilt = 0.22 if i % 2 == 0 else -0.12
        rx = math.cos(ang) * 0.48
        ry = math.sin(ang) * 0.48
        add_box(f"ArmorFin_{i}", (0.18, 0.34, 0.76), loc=(rx, ry, 0), rot=(tilt * math.sin(ang), -tilt * math.cos(ang), ang), bevel=0.025, mat=shell)

    export_glb("reactor_pod.glb")


def build_extractor():
    clear_scene()
    steel = make_mat("ExtSteel", (0.32, 0.39, 0.50, 1.0), metallic=0.78, roughness=0.34)
    dark = make_mat("ExtDark", (0.12, 0.16, 0.22, 1.0), metallic=0.84, roughness=0.42)
    accent = make_mat("ExtAccent", (0.22, 0.85, 0.98, 1.0), metallic=0.25, roughness=0.18,
                      emission=(0.20, 0.82, 1.0, 1.0), emission_strength=2.1)

    # Heavy tripod drill rig base (origin at ground Z=0)
    add_cyl("DrillCollar", 0.92, 0.28, segments=6, loc=(0, 0, 0.14), mat=dark)
    add_cyl("DrillTower", 0.42, 2.35, segments=8, loc=(0, 0, 1.32), radius2=0.34, mat=steel)
    # Central auger drill bit plunging into lunar crust
    add_cyl("DrillAuger", 0.28, 1.15, segments=6, loc=(0, 0, 0.55), radius2=0.08, mat=dark)
    # 3 angled hydraulic stabilizer legs
    for i in range(3):
        ang = (i / 3.0) * math.pi * 2.0
        lx = math.cos(ang) * 0.92
        ly = math.sin(ang) * 0.92
        add_box(
            f"Leg_{i}",
            (0.24, 0.24, 1.65),
            loc=(lx, ly, 0.72),
            rot=(-math.sin(ang) * 0.38, math.cos(ang) * 0.38, ang),
            bevel=0.03,
            mat=dark,
        )
        add_box(f"Foot_{i}", (0.42, 0.42, 0.14), loc=(lx * 1.28, ly * 1.28, 0.07), bevel=0.02, mat=steel)
    # Glowing Accent energy rings around drill tower + top Quarry Launcher crown
    for z in (0.95, 1.55, 2.15):
        add_torus(f"AccentRing_{z:.1f}", 0.52, 0.055, major_seg=18, minor_seg=8, loc=(0, 0, z), mat=accent)
    add_cyl("LaunchCap", 0.58, 0.32, segments=6, loc=(0, 0, 2.58), radius2=0.42, mat=dark)
    add_torus("AccentCrown", 0.45, 0.06, major_seg=16, minor_seg=8, loc=(0, 0, 2.78), mat=accent)

    export_glb("extractor.glb")


def main():
    build_hull_brick()
    build_glass_brick()
    build_conduit_brick()
    build_gold_brick()
    build_mag_glove()
    build_drone()
    build_launcher()
    build_reclaimer()
    build_hull_wreck()
    build_silica_cluster()
    build_copper_coil()
    build_reactor_pod()
    build_extractor()
    print(f"[generate_assets] Done! Generated 13 sci-fi .glb models in {OUT_DIR}")


if __name__ == "__main__":
    main()
