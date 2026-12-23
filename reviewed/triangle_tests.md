# Triangle tests

Exact geometry between points, segments and triangles, used by every collision.

- **Fixed:** most of these functions compared areas or squared lengths with a fixed number, which is only
  right for objects of about 1 m. The worst case was `ClosestPtSegmentSegment`: contacts between edges
  were placed at the wrong point more than half of the time with our garments.
- **Tested** against a reference in double precision, with 20,000 random cases at each of 7 sizes, from 1 m
  to 1 mm: no error is left in the functions that were tested.
- **Effect on garments:** small. On the skirt with a static body, nothing passed through the body before
  or after. In the Quality solver, the closest 1% of the edges are now 2.0 mm from the body instead of 1.1.
- **Unused:** the first `RayIntersect`, the two functions for barycentric coordinates, and the two unsigned
  distances.
- **Web version:** used by the CUDA backend for the collision with the body. WebAssembly has its own versions, without
  such thresholds.

How to read the entries: see [README.md](README.md).

## Functions

### `src/math/BasicPrimitiveTests.cu`

- `NearestPoint` (line 6)
  - comment: Point of a triangle nearest to a point, with its weights, for a triangle of the tree.
  - probable_bug: None found.
  - role_in_stated_objective: Essential: collision of vertices with the body in the Swift solver.
- `NearestPoint` (line 102)
  - comment: Same, from three points.
  - probable_bug: None found.
  - role_in_stated_objective: Useful: called by `RepulsionSolver` and predictive contact, not reviewed yet.
- `RayIntersect` (line 195)
  - comment: Whether a segment crosses a triangle, from its two ends.
  - probable_bug: Fixed: found triangles beyond the end of segments longer than 1 m, answered yes when there was nothing, and missed small triangles.
  - role_in_stated_objective: None: unused.
- `RayIntersect` (line 242)
  - comment: Where a ray crosses a triangle of the tree.
  - probable_bug: Fixed: a fixed threshold missed all the triangles with sides of about 1 mm.
  - role_in_stated_objective: Essential: fast vertices in the Swift solver.
- `InEdge` (line 286)
  - comment: Whether a point of an edge is on the outer side of the faces of another edge.
  - probable_bug: None found.
  - role_in_stated_objective: Alternative (Quality solver only): filters the contacts between edges.
- `ClosestPtSegmentSegment` (line 303)
  - comment: Nearest points of two segments.
  - probable_bug: Fixed: a fixed threshold took short segments for parallel. The result was wrong for 57% of random segments of 1 to 2 cm, the size of the edges of our garments, and 46% at 3 cm.
  - role_in_stated_objective: Essential: collision of edges with the body in the Swift solver.
- `MinDist` (line 363)
  - comment: Smallest distance between the ends of two segments.
  - probable_bug: None found.
  - role_in_stated_objective: Useful: called by predictive contact, not reviewed yet.
- `SignedVertexFaceDistance` (line 369)
  - comment: Distance from a point to the plane of a triangle, with a sign, the normal and the weights.
  - probable_bug: None found.
  - role_in_stated_objective: Alternative (Quality solver only): contacts between vertices and faces.
- `GetVertexFaceBarycentricCoordinates` (line 388)
  - comment: Weights of the point of a triangle nearest to a point.
  - probable_bug: Fixed: a fixed term made it wrong for all triangles of 3 cm or less.
  - role_in_stated_objective: None: unused.
- `GetEdgeEdgeBarycentricCoordinates` (line 404)
  - comment: Weights of the nearest points of two lines.
  - probable_bug: Fixed: same. Seen by reading, only the other one was tested.
  - role_in_stated_objective: None: unused.
- `SignedEdgeEdgeDistance` (line 420)
  - comment: Distance between two lines, with a sign, the normal and the weights.
  - probable_bug: Fixed: the normal was not of length 1, so the distance was too short, except between perpendicular edges. Wrong by more than 2% of the size of the edges in 56% of cases.
  - role_in_stated_objective: Alternative (Quality solver only): contacts between edges.
- `UnsignedVertexEdgeDistance` (line 438)
  - comment: Distance from a point to a segment.
  - probable_bug: None found.
  - role_in_stated_objective: None: unused, only called by the next one.
- `UnsignedVertexFaceDistance` (line 451)
  - comment: Distance from a point to a triangle, without a sign.
  - probable_bug: Probably returns weights with the wrong sign near the edges of the triangle. Seen by reading, not tested as it is unused.
  - role_in_stated_objective: None: unused.
