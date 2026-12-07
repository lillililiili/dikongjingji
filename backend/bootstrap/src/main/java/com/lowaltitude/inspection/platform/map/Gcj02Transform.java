package com.lowaltitude.inspection.platform.map;

/**
 * WGS84 → GCJ-02（国测局火星坐标）。平台存 WGS84（SRID 4326），高德 Web 服务只认 GCJ-02。
 * 算法是公开流传的国测局偏移公式（克拉索夫斯基椭球 a=6378245，e²=0.00669342162296594323，
 * 以 105°E、35°N 为基准的多项式加正弦项），精度约 1 米；境外坐标原样返回。纯函数，无状态。
 */
public final class Gcj02Transform {

    private static final double A = 6378245.0;
    private static final double EE = 0.00669342162296594323;

    private Gcj02Transform() {
    }

    /** 经纬度对，便于只依赖 Java 的纯函数测试。 */
    public record LngLat(double longitude, double latitude) {
    }

    public static LngLat fromWgs84(double longitude, double latitude) {
        if (outOfChina(longitude, latitude)) {
            return new LngLat(longitude, latitude);
        }
        double dLat = transformLatitude(longitude - 105.0, latitude - 35.0);
        double dLng = transformLongitude(longitude - 105.0, latitude - 35.0);
        double radLat = latitude / 180.0 * Math.PI;
        double magic = Math.sin(radLat);
        magic = 1 - EE * magic * magic;
        double sqrtMagic = Math.sqrt(magic);
        dLat = (dLat * 180.0) / ((A * (1 - EE)) / (magic * sqrtMagic) * Math.PI);
        dLng = (dLng * 180.0) / (A / sqrtMagic * Math.cos(radLat) * Math.PI);
        return new LngLat(longitude + dLng, latitude + dLat);
    }

    /** Invert the same projection used by our clients, to keep a picked pin round-trip stable. */
    public static LngLat toWgs84(double longitude, double latitude) {
        double lng = longitude;
        double lat = latitude;
        for (int i = 0; i < 6; i++) {
            LngLat projected = fromWgs84(lng, lat);
            double dx = longitude - projected.longitude();
            double dy = latitude - projected.latitude();
            lng += dx;
            lat += dy;
            if (Math.max(Math.abs(dx), Math.abs(dy)) < 0.0000001) break;
        }
        return new LngLat(lng, lat);
    }

    static boolean outOfChina(double longitude, double latitude) {
        return longitude < 72.004 || longitude > 137.8347 || latitude < 0.8293 || latitude > 55.8271;
    }

    private static double transformLatitude(double x, double y) {
        double ret = -100.0 + 2.0 * x + 3.0 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x));
        ret += (20.0 * Math.sin(6.0 * x * Math.PI) + 20.0 * Math.sin(2.0 * x * Math.PI)) * 2.0 / 3.0;
        ret += (20.0 * Math.sin(y * Math.PI) + 40.0 * Math.sin(y / 3.0 * Math.PI)) * 2.0 / 3.0;
        ret += (160.0 * Math.sin(y / 12.0 * Math.PI) + 320 * Math.sin(y * Math.PI / 30.0)) * 2.0 / 3.0;
        return ret;
    }

    private static double transformLongitude(double x, double y) {
        double ret = 300.0 + x + 2.0 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x));
        ret += (20.0 * Math.sin(6.0 * x * Math.PI) + 20.0 * Math.sin(2.0 * x * Math.PI)) * 2.0 / 3.0;
        ret += (20.0 * Math.sin(x * Math.PI) + 40.0 * Math.sin(x / 3.0 * Math.PI)) * 2.0 / 3.0;
        ret += (150.0 * Math.sin(x / 12.0 * Math.PI) + 300.0 * Math.sin(x / 30.0 * Math.PI)) * 2.0 / 3.0;
        return ret;
    }
}
