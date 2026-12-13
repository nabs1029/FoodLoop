#!/usr/bin/env node
"use strict";

const { describe, it, before } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const {
  createServer,
  haversineKm,
  isExpired,
  matchesFor,
  reset,
  receivers,
  donations,
} = require("../server.js");

function request(server, method, path, body) {
  return new Promise((resolve, reject) => {
    const addr = server.address();
    const req = http.request(
      {
        host: "127.0.0.1",
        port: addr.port,
        path,
        method,
        headers: body ? { "Content-Type": "application/json" } : {},
      },
      (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          resolve({ status: res.statusCode, body: text ? JSON.parse(text) : null });
        });
      }
    );
    req.on("error", reject);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

describe("haversineKm", () => {
  it("returns ~0 for same point", () => {
    assert.ok(haversineKm(12.97, 77.59, 12.97, 77.59) < 0.001);
  });
  it("is roughly 111km per degree latitude", () => {
    const d = haversineKm(0, 0, 1, 0);
    assert.ok(d > 110 && d < 112);
  });
});

describe("isExpired", () => {
  it("flags past dates", () => {
    assert.equal(isExpired("2000-01-01T00:00:00Z", new Date("2020-01-01T00:00:00Z")), true);
  });
  it("keeps future dates", () => {
    assert.equal(isExpired("2099-01-01T00:00:00Z", new Date("2020-01-01T00:00:00Z")), false);
  });
});

describe("API", () => {
  /** @type {import('node:http').Server} */
  let server;

  before(async () => {
    reset();
    server = createServer();
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
  });

  it("registers donor and receiver and ranks matches", async () => {
    reset();
    const donor = await request(server, "POST", "/donations", {
      name: "Rice packets",
      quantity: "20 boxes",
      expiresAt: new Date(Date.now() + 6 * 3600e3).toISOString(),
      lat: 12.97,
      lon: 77.59,
    });
    assert.equal(donor.status, 201);

    const far = await request(server, "POST", "/donations", {
      name: "Far food",
      quantity: "5",
      expiresAt: new Date(Date.now() + 48 * 3600e3).toISOString(),
      lat: 13.5,
      lon: 77.59,
    });
    assert.equal(far.status, 201);

    const expired = await request(server, "POST", "/donations", {
      name: "Expired",
      quantity: "1",
      expiresAt: new Date(Date.now() - 3600e3).toISOString(),
      lat: 12.97,
      lon: 77.59,
    });
    assert.equal(expired.status, 201);

    const recv = await request(server, "POST", "/receivers", {
      name: "Helping Hands NGO",
      lat: 12.971,
      lon: 77.591,
      capacity: 50,
    });
    assert.equal(recv.status, 201);

    const matches = await request(server, "GET", `/matches?receiverId=${recv.body.id}`);
    assert.equal(matches.status, 200);
    assert.equal(matches.body.matches.length, 2);
    assert.equal(matches.body.matches[0].donation.name, "Rice packets");
    assert.ok(matches.body.matches.every((m) => m.donation.name !== "Expired"));
  });
});
