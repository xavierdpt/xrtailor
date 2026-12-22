"""Builds garments from pattern pieces: draft (pattern), mesh and sew (sewing), drape (drape)."""


class GarmentError(ValueError):
    """A problem with the requested sizes, reported to the user without a traceback."""
