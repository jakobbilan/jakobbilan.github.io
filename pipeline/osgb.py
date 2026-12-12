"""Latitude and longitude (WGS84) to British National Grid metres, following the Ordnance Survey's guide:
a Helmert transformation to OSGB36, then the national Transverse Mercator projection. Accurate to a few metres.
The same steps as toNationalGrid in project/js/project.js."""

import math


def to_grid(lat, lon):
    rad = math.pi / 180
    a, b = 6378137.0, 6356752.3142
    e2 = 1 - (b * b) / (a * a)
    phi, lam = lat * rad, lon * rad
    nu = a / math.sqrt(1 - e2 * math.sin(phi) ** 2)
    x1 = nu * math.cos(phi) * math.cos(lam)
    y1 = nu * math.cos(phi) * math.sin(lam)
    z1 = (1 - e2) * nu * math.sin(phi)

    tx, ty, tz, s = -446.448, 125.157, -542.060, 20.4894e-6
    rx, ry, rz = (-0.1502 / 3600 * rad, -0.2470 / 3600 * rad, -0.8421 / 3600 * rad)
    x2 = tx + (1 + s) * x1 - rz * y1 + ry * z1
    y2 = ty + rz * x1 + (1 + s) * y1 - rx * z1
    z2 = tz - ry * x1 + rx * y1 + (1 + s) * z1

    a, b = 6377563.396, 6356256.909
    e2 = 1 - (b * b) / (a * a)
    p = math.sqrt(x2 * x2 + y2 * y2)
    phi = math.atan2(z2, p * (1 - e2))
    for _ in range(10):
        nu = a / math.sqrt(1 - e2 * math.sin(phi) ** 2)
        phi = math.atan2(z2 + e2 * nu * math.sin(phi), p)
    lam = math.atan2(y2, x2)

    f0, phi0, lam0 = 0.9996012717, 49 * rad, -2 * rad
    n = (a - b) / (a + b)
    sin, cos, tan2 = math.sin(phi), math.cos(phi), math.tan(phi) ** 2
    nu = a * f0 / math.sqrt(1 - e2 * sin * sin)
    rho = a * f0 * (1 - e2) / (1 - e2 * sin * sin) ** 1.5
    eta2 = nu / rho - 1
    d, t = phi - phi0, phi + phi0
    m = b * f0 * ((1 + n + 1.25 * n ** 2 + 1.25 * n ** 3) * d
                  - (3 * n + 3 * n ** 2 + 2.625 * n ** 3) * math.sin(d) * math.cos(t)
                  + (1.875 * n ** 2 + 1.875 * n ** 3) * math.sin(2 * d) * math.cos(2 * t)
                  - (35 / 24) * n ** 3 * math.sin(3 * d) * math.cos(3 * t))
    L = lam - lam0
    north = (m - 100000 + nu / 2 * sin * cos * L ** 2
             + nu / 24 * sin * cos ** 3 * (5 - tan2 + 9 * eta2) * L ** 4
             + nu / 720 * sin * cos ** 5 * (61 - 58 * tan2 + tan2 ** 2) * L ** 6)
    east = (400000 + nu * cos * L
            + nu / 6 * cos ** 3 * (nu / rho - tan2) * L ** 3
            + nu / 120 * cos ** 5 * (5 - 18 * tan2 + tan2 ** 2 + 14 * eta2 - 58 * tan2 * eta2) * L ** 5)
    return east, north
