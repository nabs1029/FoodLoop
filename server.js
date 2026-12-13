#!/usr/bin/env node
/**
 * FoodLoop — surplus food matching API (zero dependencies).
 * v0.1.0 — in-memory only; restarts clear data.
 */

"use strict";

const http = require("node:http");
const { URL } = require("node:url");

const PORT = Number(process.env.PORT || 3847);

/** @typedef {{ id: string, name: string, quantity: string, expiresAt: string, lat: number, lon: number, createdAt: string }} Donation */
/** @typedef {{ id: string, name: string, lat: number, lon: number, capacity: number, createdAt: string }} Receiver */

/** @type {Donation[]} */
const donations = [];
/** @type {Receiver[]} */
const receivers = [];

let nextDonation = 1;
let nextReceiver = 1;

function json(res, status, body) {
  const data = JSON.stringify(body, null, 2);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(data),
  });
  res.end(data);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch (err) {
        reject(Object.assign(new Error("invalid JSON body"), { status: 400 }));
      }
    });
    req.on("error", reject);
  });
}

/** Haversine distance in kilometres. */
function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

function isExpired(expiresAt, now = new Date()) {
  const t = Date.parse(expiresAt);
  if (Number.isNaN(t)) return true;
  return t <= now.getTime();
}

function hoursUntil(expiresAt, now = new Date()) {
  const t = Date.parse(expiresAt);
  if (Number.isNaN(t)) return -Infinity;
  return (t - now.getTime()) / 36e5;
}

/**
 * Rank matches for one receiver: skip expired, sort by distance then urgency.
 * Score = distanceKm + urgencyPenalty (closer-to-expiry → lower score → better).
 */
function matchesFor(receiver, now = new Date()) {
  const live = donations.filter((d) => !isExpired(d.expiresAt, now));
  return live
    .map((d) => {
      const distanceKm = haversineKm(receiver.lat, receiver.lon, d.lat, d.lon);
      const hrs = hoursUntil(d.expiresAt, now);
      const urgencyPenalty = Math.max(0, Math.min(48, hrs)) / 48; // 0 = urgent, 1 = 48h+
      const score = distanceKm + urgencyPenalty * 5; // up to +5 km equivalent for freshness
      return {
        donation: d,
        receiverId: receiver.id,
        distanceKm: Math.round(distanceKm * 1000) / 1000,
        hoursUntilExpiry: Math.round(hrs * 10) / 10,
        score: Math.round(score * 1000) / 1000,
      };
    })
    .sort((a, b) => a.score - b.score);
}

async function handler(req, res) {
  const url = new URL(req.url || "/", `http://localhost:${PORT}`);
  const path = url.pathname.replace(/\/+$/, "") || "/";

  try {
    if (req.method === "GET" && path === "/health") {
      return json(res, 200, { ok: true, version: "0.1.0", donations: donations.length, receivers: receivers.length });
    }

    if (req.method === "POST" && path === "/donations") {
      const body = await readBody(req);
      const { name, quantity, expiresAt, lat, lon } = body;
      if (!name || !quantity || !expiresAt || lat == null || lon == null) {
        return json(res, 400, { error: "name, quantity, expiresAt, lat, lon are required" });
      }
      const donation = {
        id: `d${nextDonation++}`,
        name: String(name),
        quantity: String(quantity),
        expiresAt: String(expiresAt),
        lat: Number(lat),
        lon: Number(lon),
        createdAt: new Date().toISOString(),
      };
      if (Number.isNaN(donation.lat) || Number.isNaN(donation.lon)) {
        return json(res, 400, { error: "lat/lon must be numbers" });
      }
      donations.push(donation);
      return json(res, 201, donation);
    }

    if (req.method === "GET" && path === "/donations") {
      return json(res, 200, donations);
    }

    if (req.method === "POST" && path === "/receivers") {
      const body = await readBody(req);
      const { name, lat, lon, capacity } = body;
      if (!name || lat == null || lon == null || capacity == null) {
        return json(res, 400, { error: "name, lat, lon, capacity are required" });
      }
      const receiver = {
        id: `r${nextReceiver++}`,
        name: String(name),
        lat: Number(lat),
        lon: Number(lon),
        capacity: Number(capacity),
        createdAt: new Date().toISOString(),
      };
      if ([receiver.lat, receiver.lon, receiver.capacity].some((n) => Number.isNaN(n))) {
        return json(res, 400, { error: "lat, lon, capacity must be numbers" });
      }
      receivers.push(receiver);
      return json(res, 201, receiver);
    }

    if (req.method === "GET" && path === "/receivers") {
      return json(res, 200, receivers);
    }

    if (req.method === "GET" && path === "/matches") {
      const receiverId = url.searchParams.get("receiverId");
      const now = new Date();
      if (receiverId) {
        const receiver = receivers.find((r) => r.id === receiverId);
        if (!receiver) return json(res, 404, { error: "receiver not found" });
        return json(res, 200, { receiverId, matches: matchesFor(receiver, now) });
      }
      const all = receivers.map((r) => ({
        receiverId: r.id,
        receiverName: r.name,
        matches: matchesFor(r, now).slice(0, 10),
      }));
      return json(res, 200, all);
    }

    return json(res, 404, { error: "not found" });
  } catch (err) {
    const status = err && err.status ? err.status : 500;
    return json(res, status, { error: err.message || "server error" });
  }
}

function createServer() {
  return http.createServer(handler);
}

if (require.main === module) {
  const server = createServer();
  server.listen(PORT, () => {
    console.log(`FoodLoop v0.1.0 listening on http://127.0.0.1:${PORT}`);
  });
}

module.exports = {
  createServer,
  haversineKm,
  isExpired,
  hoursUntil,
  matchesFor,
  donations,
  receivers,
  reset() {
    donations.length = 0;
    receivers.length = 0;
    nextDonation = 1;
    nextReceiver = 1;
  },
};
