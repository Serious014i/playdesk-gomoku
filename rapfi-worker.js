/* Rapfi NNUE WebAssembly Worker (GPL-3.0) */
"use strict";

let engine = null;
let ready = false;
let pendingRequest = null;

const LEVEL_CONFIG = {
  easy:   { maxNode: 80,     maxDepth: 2,  timeoutTurn: 150 },
  medium: { maxNode: 1200,   maxDepth: 4,  timeoutTurn: 350 },
  hard:   { maxNode: 25000,  maxDepth: 8,  timeoutTurn: 800 },
  master: { maxNode: 250000, maxDepth: 16, timeoutTurn: 1500 },
};

function sendCmd(cmd) {
  if (engine && typeof engine.sendCommand === "function") {
    engine.sendCommand(cmd);
  }
}

function handleStdout(line) {
  const txt = String(line || "").trim();
  if (!txt) return;

  // Match Gomocup coordinate response: "x,y"
  const m = /^(\d+)\s*,\s*(\d+)$/.exec(txt);
  if (m && pendingRequest) {
    const req = pendingRequest;
    pendingRequest = null;
    self.postMessage({
      type: "move",
      requestId: req.requestId,
      x: Number(m[1]),
      y: Number(m[2]),
      engine: "rapfi",
    });
  }
}

self.onmessage = function (e) {
  const msg = e.data || {};

  if (msg.type === "init") {
    try {
      self.importScripts("./rapfi-single.js");
      self.Rapfi({
        locateFile: function (url) {
          if (/^rapfi.*\.data$/.test(url)) return "./rapfi.data";
          return "./" + url;
        },
        wasmMemory: new WebAssembly.Memory({ initial: 1024, maximum: 4096 }),
        onReceiveStdout: handleStdout,
        onReceiveStderr: function () {},
        onExit: function () {},
        setStatus: function () {},
      })
        .then(function (instance) {
          engine = instance;
          sendCmd("START 15");
          sendCmd("INFO rule 0");
          sendCmd("INFO game_type 0");
          sendCmd("INFO max_memory 33554432");
          sendCmd("INFO thread_num 1");
          ready = true;
          self.postMessage({ type: "ready" });
        })
        .catch(function (err) {
          self.postMessage({ type: "error", message: String(err && err.message ? err.message : err) });
        });
    } catch (err) {
      self.postMessage({ type: "error", message: String(err && err.message ? err.message : err) });
    }
    return;
  }

  if (msg.type === "move") {
    if (!ready || !engine) {
      self.postMessage({ type: "fallback", requestId: msg.requestId });
      return;
    }
    const cfg = LEVEL_CONFIG[msg.difficulty] || LEVEL_CONFIG.medium;
    pendingRequest = { requestId: msg.requestId };

    sendCmd("INFO max_node " + cfg.maxNode);
    sendCmd("INFO max_depth " + cfg.maxDepth);
    sendCmd("INFO timeout_turn " + cfg.timeoutTurn);
    sendCmd("INFO timeout_match 0");
    sendCmd("INFO time_left 999999");

    const board = msg.board || [];
    const size = msg.size || 15;
    const aiMark = msg.aiMark || 2;
    const oppMark = aiMark === 1 ? 2 : 1;

    sendCmd("BOARD");
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const v = board[y * size + x];
        if (v === aiMark) sendCmd(x + "," + y + ",1");
        else if (v === oppMark) sendCmd(x + "," + y + ",2");
      }
    }
    sendCmd("DONE");
  }
};
