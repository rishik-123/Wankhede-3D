# WANKHEDE STADIUM - REFERENCE-BASED INTERIOR GENERATOR
# Blender 3.6+ / 4.x
# Creates an APPROXIMATE, editable stadium interior based on the supplied
# interior photos, aerial views and seating-plan image.
#
# Run: Blender > Scripting > New > paste/open this file > Run Script.
# Save a copy of your .blend before running. The script clears the current scene.

import bpy
import math
import os
from mathutils import Vector

# ============================================================
# CONFIGURATION - edit these values to adjust the model
# ============================================================
CFG = {
    "field_rx": 66.0,          # oval field half-width
    "field_ry": 49.0,          # oval field half-length
    "lower_rows": 12,
    "level2_rows": 7,
    "level3_rows": 8,
    "level4_rows": 5,
    "row_depth": 0.82,
    "row_rise": 0.42,
    "seat_width": 0.58,
    "seat_depth": 0.48,
    "seat_height": 0.42,
    "seat_step_angle": 0.055,  # increase for wider radial aisles
    "roof_z": 31.0,
    "roof_inner_rx": 70.0,
    "roof_inner_ry": 53.0,
    "roof_outer_rx": 108.0,
    "roof_outer_ry": 84.0,
    "roof_panels": 48,
    "seats_per_batch": 100000,
    "create_individual_seat_details": True,
    "create_scoreboard": True,
    "create_floodlights": True,
    "create_outer_facade": True,
}

# ============================================================
# CLEAN SCENE AND COLLECTIONS
# ============================================================
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)

for c in list(bpy.data.collections):
    if c.name != "Collection":
        bpy.data.collections.remove(c)

def collection(name):
    c = bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(c)
    return c

COL_FIELD = collection("01 - FIELD")
COL_STANDS = collection("02 - SEATING BOWL")
COL_SEATS = collection("03 - SEATS")
COL_ROOF = collection("04 - ROOF AND TRUSSES")
COL_DETAILS = collection("05 - STADIUM DETAILS")
COL_LIGHTS = collection("06 - LIGHTS AND CAMERA")

def move_to(obj, col):
    for old in list(obj.users_collection):
        old.objects.unlink(obj)
    col.objects.link(obj)
    return obj

# ============================================================
# MATERIALS
# ============================================================
def mat(name, color, metallic=0.0, rough=0.75):
    m = bpy.data.materials.new(name)
    m.diffuse_color = (*color, 1)
    m.use_nodes = True
    bs = m.node_tree.nodes.get("Principled BSDF")
    bs.inputs["Base Color"].default_value = (*color, 1)
    bs.inputs["Metallic"].default_value = metallic
    bs.inputs["Roughness"].default_value = rough
    return m

M_GRASS = mat("Outfield - natural green", (0.12, 0.29, 0.075))
M_PITCH = mat("Pitch - prepared brown", (0.48, 0.30, 0.16))
M_LINE = mat("Pitch markings", (0.88, 0.85, 0.70))
M_CONC = mat("Weathered concrete", (0.39, 0.40, 0.38))
M_CONC_LIGHT = mat("Concrete edges", (0.56, 0.55, 0.49))
M_STEEL = mat("Dark structural steel", (0.055, 0.065, 0.068), 0.72, 0.35)
M_STEEL_LIGHT = mat("Weathered truss steel", (0.30, 0.31, 0.28), 0.65, 0.42)
M_CANOPY = mat("Warm off-white roof fabric", (0.73, 0.69, 0.56), 0.05, 0.65)
M_RED = mat("Stand seats - red", (0.52, 0.025, 0.025), 0.05, 0.55)
M_BLUE = mat("Stand seats - blue", (0.025, 0.10, 0.31), 0.05, 0.55)
M_NAVY = mat("Stand seats - deep navy", (0.012, 0.035, 0.10), 0.05, 0.55)
M_WHITE = mat("Stand seats - pale", (0.72, 0.72, 0.66), 0.02, 0.6)
M_DARK = mat("Tunnel and facade dark", (0.025, 0.03, 0.032), 0.1, 0.7)
M_SCREEN = mat("Scoreboard screen", (0.008, 0.018, 0.025), 0.1, 0.25)

# ============================================================
# GEOMETRY HELPERS
# ============================================================
def mesh_obj(name, verts, faces, material, col):
    me = bpy.data.meshes.new(name + " Mesh")
    me.from_pydata(verts, [], faces)
    me.materials.append(material)
    me.update()
    ob = bpy.data.objects.new(name, me)
    col.objects.link(ob)
    return ob

def cube_obj(name, loc, dims, material, col, bevel=0.0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
    ob = bpy.context.object
    ob.name = name
    ob.dimensions = dims
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    ob.data.materials.append(material)
    if bevel:
        mod = ob.modifiers.new("Small softened edges", "BEVEL")
        mod.width = bevel
        mod.segments = 2
    return move_to(ob, col)

def beam(name, a, b, radius, material, col, vertices=8):
    a, b = Vector(a), Vector(b)
    d = b - a
    mid = (a + b) / 2
    bpy.ops.mesh.primitive_cylinder_add(
        vertices=vertices, radius=radius, depth=d.length, location=mid
    )
    ob = bpy.context.object
    ob.name = name
    ob.rotation_euler = d.to_track_quat('Z', 'Y').to_euler()
    ob.data.materials.append(material)
    return move_to(ob, col)

def ring_mesh(name, rx, ry, z, width, material, col, segments=240):
    verts, faces = [], []
    for i in range(segments):
        a = 2 * math.pi * i / segments
        for r in (-width/2, width/2):
            verts.append(((rx+r)*math.cos(a), (ry+r)*math.sin(a), z))
    for i in range(segments):
        j = (i+1) % segments
        faces.append((2*i, 2*j, 2*j+1, 2*i+1))
    ob = mesh_obj(name, verts, faces, material, col)
    sol = ob.modifiers.new("Ring thickness", "SOLIDIFY")
    sol.thickness = 0.45
    return ob

def ellipse_solid(name, rx, ry, depth, z, material, col):
    bpy.ops.mesh.primitive_cylinder_add(
        vertices=192, radius=1, depth=depth, location=(0, 0, z)
    )
    ob = bpy.context.object
    ob.name = name
    ob.scale.x = rx
    ob.scale.y = ry
    ob.data.materials.append(material)
    return move_to(ob, col)

# ============================================================
# FIELD - OVAL OUTFIELD, PITCH, CREASES AND BOUNDARY
# ============================================================
ellipse_solid("Oval cricket outfield", CFG["field_rx"], CFG["field_ry"],
              0.35, 0.0, M_GRASS, COL_FIELD)

cube_obj("Central prepared pitch", (0, 0, 0.23), (21, 3.4, 0.12),
         M_PITCH, COL_FIELD, 0.04)

for x in (-8.5, 8.5):
    cube_obj("Pitch crease", (x, 0, 0.30), (0.14, 3.9, 0.025),
             M_LINE, COL_FIELD)

# Small central strip markings
for y in (-1.25, 1.25):
    cube_obj("Pitch side marking", (0, y, 0.30), (19, 0.045, 0.025),
             M_LINE, COL_FIELD)

ring_mesh("Boundary rope", CFG["field_rx"]+1.5, CFG["field_ry"]+1.5,
          0.22, 0.35, M_LINE, COL_FIELD)

# ============================================================
# STAND PLAN
# The plan image shows named stand zones and several levels.
# The geometry is arranged as an oval ring with deliberate gate gaps.
# ============================================================
# Angles are measured around the field. Gate gaps are approximated.
GATE_CENTRES_DEG = [0, 45, 90, 135, 180, 225, 270, 315]
GATE_HALF_WIDTH_DEG = 5.0

def in_gate_gap(deg):
    for centre in GATE_CENTRES_DEG:
        delta = abs((deg-centre+180) % 360 - 180)
        if delta < GATE_HALF_WIDTH_DEG:
            return True
    return False

# The tiers use an oval radial profile; each level steps outward and upward.
TIERS = [
    ("Level 1 - Lower Stand", CFG["lower_rows"], 70.0, 54.0, 1.0),
    ("Level 2 - Corporate / Middle", CFG["level2_rows"], 80.0, 63.0, 7.3),
    ("Level 3 - Upper Stand", CFG["level3_rows"], 90.0, 72.0, 12.2),
    ("Level 4 - Top Stand", CFG["level4_rows"], 99.0, 79.0, 18.0),
]

# Stand decks / concourse fascia rings between levels
for name, rx, ry, z in [
    ("Lower concourse fascia", 79.0, 62.0, 7.0),
    ("Middle concourse fascia", 89.0, 71.0, 12.0),
    ("Upper concourse fascia", 98.0, 78.0, 17.5),
]:
    ring_mesh(name, rx, ry, z, 2.3, M_CONC, COL_STANDS)

# Riser rings provide the visible stepped bowl profile.
for tier_name, rows, base_rx, base_ry, base_z in TIERS:
    for r in range(rows):
        rx = base_rx + r * CFG["row_depth"]
        ry = base_ry + r * CFG["row_depth"]
        z = base_z + r * CFG["row_rise"]
        ring_mesh(f"{tier_name} row riser {r+1}", rx, ry, z,
                  0.22, M_CONC_LIGHT, COL_STANDS)

# ============================================================
# SEATS - combined mesh per material for manageable scene size
# ============================================================
def seat_material_for(angle_deg, row, tier_index):
    # Broad alternating blocks, inspired by the visible blue/navy seating.
    sector = int((angle_deg % 360) // 45)
    if sector in (0, 1, 6, 7):
        return M_BLUE if (row + sector) % 4 else M_WHITE
    if sector in (2, 3):
        return M_NAVY if row % 3 else M_BLUE
    return M_BLUE if row % 4 else M_RED

seat_verts = {M_BLUE: [], M_NAVY: [], M_RED: [], M_WHITE: []}
seat_faces = {M_BLUE: [], M_NAVY: [], M_RED: [], M_WHITE: []}

# Local cuboid seat geometry. The seat is oriented tangentially to the bowl.
base_corners = [
    (-0.5, -0.5, 0), (0.5, -0.5, 0),
    (0.5, 0.5, 0), (-0.5, 0.5, 0),
    (-0.5, -0.5, 1), (0.5, -0.5, 1),
    (0.5, 0.5, 1), (-0.5, 0.5, 1)
]
box_faces = [
    (0,1,2,3), (4,7,6,5), (0,4,5,1),
    (1,5,6,2), (2,6,7,3), (3,7,4,0)
]

if CFG["create_individual_seat_details"]:
    for ti, (tier_name, rows, base_rx, base_ry, base_z) in enumerate(TIERS):
        for row in range(rows):
            rx = base_rx + row * CFG["row_depth"]
            ry = base_ry + row * CFG["row_depth"]
            z = base_z + row * CFG["row_rise"] + 0.24

            # Arc length determines approximate seat count.
            circumference_est = 2 * math.pi * (rx + ry) / 2
            count = max(80, int(circumference_est / 0.78))
            for j in range(count):
                angle = 2 * math.pi * (j + 0.5) / count
                deg = math.degrees(angle)
                if in_gate_gap(deg):
                    continue

                x = rx * math.cos(angle)
                y = ry * math.sin(angle)
                material = seat_material_for(deg, row, ti)
                verts = seat_verts[material]
                faces = seat_faces[material]
                offset = len(verts)

                # Tangent direction = local X; radial direction = local Y.
                ca, sa = math.cos(angle), math.sin(angle)
                w, d, h = CFG["seat_width"], CFG["seat_depth"], CFG["seat_height"]
                for lx, ly, lz in base_corners:
                    tx = (lx-0.5) * w
                    ry_local = (ly-0.5) * d
                    vx = x + tx*(-sa) + ry_local*ca
                    vy = y + tx*ca + ry_local*sa
                    vz = z + lz*h
                    verts.append((vx, vy, vz))
                for f in box_faces:
                    faces.append(tuple(offset+k for k in f))

    for material, verts in seat_verts.items():
        if verts:
            mesh_obj("Seat blocks - " + material.name, verts,
                     seat_faces[material], material, COL_SEATS)

# ============================================================
# GATE TUNNELS / RADIAL AISLE VISUALS
# ============================================================
for idx, deg in enumerate(GATE_CENTRES_DEG):
    a = math.radians(deg)
    rx, ry = 87.0, 69.0
    x, y = rx*math.cos(a), ry*math.sin(a)
    # Tunnel portal is a dark opening-like rectangular volume.
    cube_obj(f"Gate {idx+1} tunnel", (x, y, 5.0), (5.0, 3.0, 5.0),
             M_DARK, COL_DETAILS)
    # Concrete radial aisle strip, placed just outside the field edge.
    beam(f"Radial aisle guide {idx+1}",
         (CFG["field_rx"]*math.cos(a), CFG["field_ry"]*math.sin(a), 0.55),
         (x, y, 1.5), 0.65, M_CONC_LIGHT, COL_DETAILS, 6)

# ============================================================
# NAMED STAND SIGNAGE - plan-derived labels, approximate positions
# ============================================================
def add_text(name, body, loc, rotation_z, size=2.0):
    cu = bpy.data.curves.new(name, type='FONT')
    cu.body = body
    cu.size = size
    cu.extrude = 0.025
    ob = bpy.data.objects.new(name, cu)
    COL_DETAILS.objects.link(ob)
    ob.location = loc
    ob.rotation_euler[2] = rotation_z
    cu.materials.append(M_LINE)
    return ob

labels = [
    ("NORTH STAND", (0, 83, 15), 0),
    ("GRAND STAND", (0, -91, 15), math.pi),
    ("WEST STAND", (-99, 0, 15), math.pi/2),
    ("EAST STAND", (99, 0, 15), -math.pi/2),
    ("SOUTH EAST", (72, -66, 15), -math.pi/4),
]
for name, loc, rot in labels:
    add_text("Stand sign - " + name, name, loc, rot, 2.0)

# ============================================================
# ROOF - open centre, perimeter steel ring and repeated canopy
# ============================================================
# Main inner and outer truss rings.
ring_mesh("Roof inner steel ring", CFG["roof_inner_rx"],
          CFG["roof_inner_ry"], CFG["roof_z"], 1.0, M_STEEL_LIGHT, COL_ROOF)
ring_mesh("Roof outer steel ring", CFG["roof_outer_rx"],
          CFG["roof_outer_ry"], CFG["roof_z"]+1.0, 1.2, M_STEEL, COL_ROOF)

# Radial roof rafters and triangulated truss braces.
N = CFG["roof_panels"]
for i in range(N):
    a = 2*math.pi*i/N
    ai = (CFG["roof_inner_rx"]*math.cos(a),
          CFG["roof_inner_ry"]*math.sin(a), CFG["roof_z"])
    ao = (CFG["roof_outer_rx"]*math.cos(a),
          CFG["roof_outer_ry"]*math.sin(a), CFG["roof_z"]+1.0)
    beam(f"Roof radial rafter {i+1}", ai, ao, 0.22,
         M_STEEL_LIGHT, COL_ROOF, 6)

    # Diagonal cross-bracing between adjacent radial rafters.
    a2 = 2*math.pi*(i+1)/N
    mid1 = (0.5*(CFG["roof_inner_rx"]+CFG["roof_outer_rx"])*math.cos(a),
            0.5*(CFG["roof_inner_ry"]+CFG["roof_outer_ry"])*math.sin(a),
            CFG["roof_z"]+0.4)
    mid2 = (0.5*(CFG["roof_inner_rx"]+CFG["roof_outer_rx"])*math.cos(a2),
            0.5*(CFG["roof_inner_ry"]+CFG["roof_outer_ry"])*math.sin(a2),
            CFG["roof_z"]+0.4)
    beam(f"Roof truss diagonal {i+1}", ai, mid2, 0.10,
         M_STEEL, COL_ROOF, 5)
    beam(f"Roof truss diagonal return {i+1}", ao, mid1, 0.10,
         M_STEEL, COL_ROOF, 5)

# Cream roof panels as curved, slightly raised mesh strips.
panel_verts, panel_faces = [], []
for i in range(N):
    a0 = 2*math.pi*i/N + 0.012
    a1 = 2*math.pi*(i+1)/N - 0.012
    base = len(panel_verts)
    for a in (a0, a1):
        for rx, ry, z in [
            (CFG["roof_inner_rx"]+2, CFG["roof_inner_ry"]+2, CFG["roof_z"]+0.35),
            (CFG["roof_outer_rx"]-2, CFG["roof_outer_ry"]-2, CFG["roof_z"]+1.0)
        ]:
            panel_verts.append((rx*math.cos(a), ry*math.sin(a), z))
    panel_faces.append((base, base+2, base+3, base+1))
roof_panels = mesh_obj("Repeated cream roof canopy panels",
                       panel_verts, panel_faces, M_CANOPY, COL_ROOF)
solid = roof_panels.modifiers.new("Canopy fabric thickness", "SOLIDIFY")
solid.thickness = 0.16

# Outer support columns.
for i in range(24):
    a = 2*math.pi*i/24
    x = 105*math.cos(a)
    y = 82*math.sin(a)
    beam(f"Outer roof column {i+1}", (x,y,2), (x,y,CFG["roof_z"]),
         0.48, M_STEEL, COL_ROOF, 10)

# ============================================================
# SCOREBOARD - placed on one side of the bowl
# ============================================================
if CFG["create_scoreboard"]:
    # Face points approximately towards field centre.
    loc = (-77, 37, 17)
    screen = cube_obj("Large stadium scoreboard", loc, (17, 1.0, 8),
                      M_SCREEN, COL_DETAILS, 0.15)
    add_text("Scoreboard title", "WANKHEDE STADIUM",
             (-85, 36.35, 19), 0, 1.1)
    add_text("Scoreboard info", "SCORE  |  OVERS  |  MATCH",
             (-85, 36.3, 16.7), 0, 0.65)

# ============================================================
# FLOODLIGHT MASTS - approximate positions
# ============================================================
if CFG["create_floodlights"]:
    for i, deg in enumerate((25, 155, 205, 335)):
        a = math.radians(deg)
        x, y = 113*math.cos(a), 88*math.sin(a)
        beam(f"Floodlight mast {i+1}", (x,y,1), (x,y,49),
             0.42, M_STEEL, COL_DETAILS, 10)
        cube_obj(f"Floodlight panel {i+1}", (x,y,49),
                 (5.0, 1.0, 2.0), M_CONC_LIGHT, COL_DETAILS)

# ============================================================
# EXTERIOR FACADE BAND - visible beneath seating bowl
# ============================================================
if CFG["create_outer_facade"]:
    ring_mesh("Outer stadium facade band", 108, 84, 3.2,
              2.0, M_CONC, COL_DETAILS)
    ring_mesh("Facade upper trim", 109, 85, 5.2,
              0.65, M_STEEL_LIGHT, COL_DETAILS)

# Foundation
ellipse_solid("Stadium base foundation", 112, 88, 2.0, -1.2,
              M_CONC, COL_DETAILS)

# ============================================================
# CAMERA, LIGHTS AND VIEW
# ============================================================
bpy.ops.object.camera_add(location=(155, -190, 145))
camera = move_to(bpy.context.object, COL_LIGHTS)
camera.name = "Interior overview camera"
direction = Vector((0, 0, 12)) - camera.location
camera.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()
camera.data.lens = 42
bpy.context.scene.camera = camera

bpy.ops.object.light_add(type='AREA', location=(0, -25, 105))
key = move_to(bpy.context.object, COL_LIGHTS)
key.name = "Large soft stadium light"
key.data.energy = 24000
key.data.shape = 'DISK'
key.data.size = 95

bpy.ops.object.light_add(type='AREA', location=(70, 70, 65))
fill = move_to(bpy.context.object, COL_LIGHTS)
fill.name = "Roof fill light"
fill.data.energy = 12000
fill.data.size = 65

world = bpy.context.scene.world
if world:
    world.color = (0.22, 0.22, 0.22)

scene = bpy.context.scene
engine_items = {item.identifier for item in scene.render.bl_rna.properties['engine'].enum_items}
scene.render.engine = 'BLENDER_EEVEE_NEXT' if 'BLENDER_EEVEE_NEXT' in engine_items else 'BLENDER_EEVEE'
scene.render.resolution_x = 1600
scene.render.resolution_y = 1200
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = 'PNG'
scene.view_settings.view_transform = 'AgX'

# Set viewport to camera view and select nothing.
bpy.ops.object.select_all(action='DESELECT')
for area in bpy.context.screen.areas:
    if area.type == 'VIEW_3D':
        area.spaces.active.region_3d.view_perspective = 'CAMERA'

print("WANKHEDE STADIUM INTERIOR GENERATED.")
print("Approximate reference-based model. Inspect proportions and adjust CFG.")
print("Save the .blend file before exporting to GLB.")

# Export a deployable model for the Wankhede web scene.
output_path = os.path.abspath(
    os.path.join(os.path.dirname(__file__), "..", "public", "models", "wankhede_stadium.glb")
)
os.makedirs(os.path.dirname(output_path), exist_ok=True)
bpy.ops.export_scene.gltf(
    filepath=output_path,
    export_format='GLB',
    export_apply=True,
    export_cameras=False,
    export_lights=False,
)
print(f"GLB exported: {output_path}")
