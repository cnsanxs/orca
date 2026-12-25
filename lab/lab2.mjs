// src/main/daemon/transport/client/daemon-client-token.ts
import { hkdfSync } from "node:crypto";
import { readFileSync } from "node:fs";
var DAEMON_START_BASE_KEY_INFO = "orca daemon-client-start-key v1";
function readDaemonClientToken(tokenPath) {
  try {
    return readFileSync(tokenPath, "utf-8").trim();
  } catch (error) {
    if (error?.code === "ENOENT") {
      return "";
    }
    throw error;
  }
}
function replaceAuthenticatedStartBaseKey(previous, token, launchNonce) {
  previous?.fill(0);
  if (!token || !launchNonce) {
    return null;
  }
  const seed = Buffer.from(token, "utf8");
  try {
    return Buffer.from(hkdfSync("sha256", seed, launchNonce, DAEMON_START_BASE_KEY_INFO, 32));
  } finally {
    seed.fill(0);
  }
}
function derivePurposeStartKey(baseKey, launchNonce, purpose) {
  if (!baseKey || !launchNonce || !purpose) {
    return null;
  }
  return {
    launchNonce,
    key: Buffer.from(hkdfSync("sha256", baseKey, launchNonce, purpose, 32))
  };
}
function clearStartKey(key) {
  key?.fill(0);
  return null;
}

// src/main/daemon/transport/client/daemon-client.ts
import { randomUUID } from "node:crypto";

// src/shared/text/owned-utf16-suffix.ts
var COPY_BLOCK_CODE_UNITS = 4 * 1024;
function copyUtf16SuffixToOwnedString(value, suffixCodeUnits) {
  const suffixLength = Math.max(0, Math.min(value.length, suffixCodeUnits));
  const start = value.length - suffixLength;
  const blocks = [];
  const codeUnits = [];
  codeUnits.length = Math.min(COPY_BLOCK_CODE_UNITS, suffixLength);
  for (let offset = start;offset < value.length; offset += COPY_BLOCK_CODE_UNITS) {
    const blockLength = Math.min(COPY_BLOCK_CODE_UNITS, value.length - offset);
    codeUnits.length = blockLength;
    for (let index = 0;index < blockLength; index += 1) {
      codeUnits[index] = value.charCodeAt(offset + index);
    }
    blocks.push(String.fromCharCode(...codeUnits));
  }
  return blocks.join("");
}

// src/shared/text/own-retained-string.ts
var MIN_SLICED_STRING_LENGTH = 13;
var SCRATCH_MAX_CODE_UNITS = 4096;
var ROUND_TRIP_PROBE = "\uD800a\uDFFF\x00漢";
var copyString = null;
function detectBufferCopier() {
  const buffer = globalThis.Buffer;
  if (typeof buffer?.from !== "function" || typeof buffer?.allocUnsafe !== "function") {
    return null;
  }
  let scratch;
  try {
    scratch = buffer.allocUnsafe(SCRATCH_MAX_CODE_UNITS * 2);
    const probeBytes = ROUND_TRIP_PROBE.length * 2;
    scratch.write(ROUND_TRIP_PROBE, 0, probeBytes, "utf16le");
    if (scratch.toString("utf16le", 0, probeBytes) !== ROUND_TRIP_PROBE || buffer.from(ROUND_TRIP_PROBE, "utf16le").toString("utf16le") !== ROUND_TRIP_PROBE) {
      return null;
    }
  } catch {
    return null;
  }
  return (value) => {
    if (value.length <= SCRATCH_MAX_CODE_UNITS) {
      const bytes = value.length * 2;
      scratch.write(value, 0, bytes, "utf16le");
      return scratch.toString("utf16le", 0, bytes);
    }
    return buffer.from(value, "utf16le").toString("utf16le");
  };
}
function resolveCopyString() {
  if (!copyString) {
    copyString = detectBufferCopier() ?? ((value) => copyUtf16SuffixToOwnedString(value, value.length));
  }
  return copyString;
}
function ownRetainedString(value) {
  if (value.length < MIN_SLICED_STRING_LENGTH) {
    return value;
  }
  return resolveCopyString()(value);
}

// src/shared/text/utf8-byte-limits.ts
function readUtf8CodePointAt(text, index) {
  const leadUnit = text.charCodeAt(index);
  if (leadUnit < 55296 || leadUnit > 56319 || index + 1 >= text.length) {
    return leadUnit;
  }
  const trailUnit = text.charCodeAt(index + 1);
  if (trailUnit < 56320 || trailUnit > 57343) {
    return leadUnit;
  }
  return (leadUnit - 55296) * 1024 + (trailUnit - 56320) + 65536;
}
var MAX_UTF8_SCRATCH_BYTES = 1024 * 1024;
var utf8Encoder = new TextEncoder;
var utf8Scratch = new Uint8Array(0);
function clampUtf8TextPrefix(text, maxBytes) {
  if (!text || maxBytes <= 0) {
    return "";
  }
  let bytes = 0;
  let end = 0;
  while (end < text.length) {
    const codePoint = readUtf8CodePointAt(text, end);
    const codePointBytes = getUtf8ByteLengthForCodePoint(codePoint);
    if (bytes + codePointBytes > maxBytes) {
      break;
    }
    bytes += codePointBytes;
    end += codePoint > 65535 ? 2 : 1;
  }
  return end === text.length ? text : text.slice(0, end);
}
function getUtf8ByteLengthForCodePoint(codePoint) {
  if (codePoint <= 127) {
    return 1;
  }
  if (codePoint <= 2047) {
    return 2;
  }
  if (codePoint <= 65535) {
    return 3;
  }
  return 4;
}

// src/shared/terminal/protocol/escape/terminal-escape-introducer.ts
function classifyTerminalEscapeIntroducer(code) {
  if (code === 91) {
    return "csi";
  }
  if (code === 93) {
    return "osc";
  }
  if (code === 80 || code === 88 || code === 94 || code === 95) {
    return "string";
  }
  if (code >= 32 && code <= 47) {
    return "intermediate";
  }
  if (code < 32 || code === 127) {
    return "execute";
  }
  return "final";
}
function findTerminalEscapeSequenceEnd(value, escapeIndex, introducer) {
  if (introducer === "csi") {
    for (let index = escapeIndex + 2;index < value.length; index += 1) {
      const code = value.charCodeAt(index);
      if (code >= 64 && code <= 126) {
        return index;
      }
    }
    return -1;
  }
  if (introducer === "osc" || introducer === "string") {
    for (let index = escapeIndex + 2;index < value.length; index += 1) {
      const code = value.charCodeAt(index);
      if (code === 7 && introducer === "osc") {
        return index;
      }
      if (code === 27 && value.charCodeAt(index + 1) === 92) {
        return index + 1;
      }
    }
    return -1;
  }
  if (introducer === "intermediate") {
    let index = escapeIndex + 2;
    let code = value.charCodeAt(index);
    while (code >= 32 && code <= 47) {
      index += 1;
      code = value.charCodeAt(index);
    }
    if (index === value.length) {
      return -1;
    }
    return code >= 48 && code <= 126 ? index : index - 1;
  }
  return escapeIndex + 1;
}

// src/shared/json-stream/terminal-escape-prefix.ts
var ESC = 27;
var OPEN_BRACE = 123;
var MAX_ESCAPE_PREFIX_CHARS = 64 * 1024;
function sequenceEnd(line, index, csi) {
  let unit = line.charCodeAt(index);
  while (csi && unit >= 48 && unit <= 63) {
    index += 1;
    unit = line.charCodeAt(index);
  }
  while (unit >= 32 && unit <= 47) {
    index += 1;
    unit = line.charCodeAt(index);
  }
  return unit >= (csi ? 64 : 48) && unit <= 126 ? index + 1 : -1;
}
function escapePrefixEnd(text) {
  if (text.charCodeAt(0) !== ESC) {
    return -1;
  }
  const prefix = text.slice(0, MAX_ESCAPE_PREFIX_CHARS);
  let end = 0;
  while (prefix.charCodeAt(end) === ESC) {
    const introducer = classifyTerminalEscapeIntroducer(prefix.charCodeAt(end + 1));
    if (introducer === "osc" || introducer === "string") {
      const last = findTerminalEscapeSequenceEnd(prefix, end, introducer);
      end = last === -1 ? -1 : last + 1;
    } else {
      const csi = introducer === "csi";
      end = sequenceEnd(prefix, csi ? end + 2 : end + 1, csi);
    }
    if (end === -1) {
      return -1;
    }
  }
  return end;
}
function withoutTerminalEscapePrefix(line) {
  const end = escapePrefixEnd(line);
  return end !== -1 && line.charCodeAt(end) === OPEN_BRACE ? line.slice(end) : line;
}

// src/shared/json-stream/main-process-ndjson-framer.ts
var NDJSON_MAX_LINE_BYTES = 16 * 1024 * 1024;
var REJECTED_LINE_PREFIX_MAX_BYTES = 64 * 1024;
var PAUSED_COMPLETE_RECORD_QUEUE_MAX_BYTES = 64 * 1024 * 1024;

class NdjsonLineTooLongError extends Error {
  lineBytes;
  maxLineBytes;
  constructor(lineBytes, maxLineBytes) {
    super(`NDJSON line exceeds max ${maxLineBytes} bytes (${lineBytes} bytes encoded)`);
    this.lineBytes = lineBytes;
    this.maxLineBytes = maxLineBytes;
    this.name = "NdjsonLineTooLongError";
  }
}
function detachFrom(part, source) {
  return part.length === source.length ? part : ownRetainedString(part);
}
function createIncrementalNdjsonFramer(onRecord, onRejected, options = {}) {
  const maxLineBytes = Math.max(1, options.maxLineBytes ?? NDJSON_MAX_LINE_BYTES);
  const unbounded = maxLineBytes === Number.POSITIVE_INFINITY;
  const maxPendingInputBytes = Math.max(REJECTED_LINE_PREFIX_MAX_BYTES, maxLineBytes * 2);
  let lineSegments = [];
  let lineBytes = 0;
  let prefixSegments = [];
  let prefixBytes = 0;
  let discardingOversizedLine = false;
  let discardingPausedSuffix = false;
  let pendingInput = null;
  let pausedCompleteInput = [];
  let pausedCompleteInputBytes = 0;
  let pausedCompleteInputOverflowed = false;
  const maxQueuedCompleteInputBytes = Math.max(maxPendingInputBytes, PAUSED_COMPLETE_RECORD_QUEUE_MAX_BYTES);
  const clearLine = () => {
    lineSegments = [];
    lineBytes = 0;
    prefixSegments = [];
    prefixBytes = 0;
  };
  const rememberPrefix = (segment, segmentBytes) => {
    const remainingBytes = REJECTED_LINE_PREFIX_MAX_BYTES - prefixBytes;
    if (remainingBytes <= 0 || segment.length === 0) {
      return;
    }
    if (segmentBytes <= remainingBytes) {
      prefixSegments.push(segment);
      prefixBytes += segmentBytes;
      return;
    }
    prefixSegments.push(clampUtf8TextPrefix(segment, remainingBytes));
    prefixBytes = REJECTED_LINE_PREFIX_MAX_BYTES;
  };
  const queuePausedCompleteInput = (complete, source) => {
    if (complete.length === 0 || pausedCompleteInputOverflowed) {
      return;
    }
    const completeBytes = Buffer.byteLength(complete, "utf8");
    if (pausedCompleteInputBytes + completeBytes > maxQueuedCompleteInputBytes) {
      pausedCompleteInputOverflowed = true;
      onRejected({
        kind: "line-too-long",
        maxLineBytes: maxQueuedCompleteInputBytes,
        observedBytes: pausedCompleteInputBytes + completeBytes,
        droppedCompleteRecords: true,
        prefix: ownRetainedString(clampUtf8TextPrefix(complete, REJECTED_LINE_PREFIX_MAX_BYTES))
      });
      return;
    }
    pausedCompleteInput.push(detachFrom(complete, source));
    pausedCompleteInputBytes += completeBytes;
  };
  const retainPendingSuffix = (suffix, source) => {
    if (suffix.length === 0) {
      pendingInput = null;
      return;
    }
    const suffixBytes = Buffer.byteLength(suffix, "utf8");
    if (suffixBytes > maxPendingInputBytes) {
      pendingInput = null;
      discardingPausedSuffix = true;
      onRejected({
        kind: "line-too-long",
        maxLineBytes: maxPendingInputBytes,
        observedBytes: suffixBytes,
        prefix: ownRetainedString(clampUtf8TextPrefix(suffix, REJECTED_LINE_PREFIX_MAX_BYTES))
      });
      return;
    }
    pendingInput = detachFrom(suffix, source);
  };
  const retainPausedInput = (input, source = input) => {
    const newlineIndex = input.lastIndexOf(`
`);
    queuePausedCompleteInput(newlineIndex === -1 ? "" : input.slice(0, newlineIndex + 1), source);
    retainPendingSuffix(newlineIndex === -1 ? input : input.slice(newlineIndex + 1), source);
  };
  const process2 = (input) => {
    let cursor = 0;
    while (cursor < input.length) {
      if (lineSegments.length === 0 && !discardingOversizedLine && options.beforeLine?.(input, cursor)) {
        retainPausedInput(input.slice(cursor), input);
        return;
      }
      const newlineIndex = input.indexOf(`
`, cursor);
      const hasNewline = newlineIndex !== -1;
      const end = hasNewline ? newlineIndex : input.length;
      const segment = input.slice(cursor, end);
      cursor = hasNewline ? end + 1 : end;
      if (discardingOversizedLine) {
        if (hasNewline) {
          discardingOversizedLine = false;
          clearLine();
        } else {
          return;
        }
      } else {
        const segmentBytes = unbounded ? 0 : Buffer.byteLength(segment, "utf8");
        const nextLineBytes = lineBytes + segmentBytes;
        if (nextLineBytes > maxLineBytes) {
          rememberPrefix(segment, segmentBytes);
          const rejected = {
            kind: "line-too-long",
            maxLineBytes,
            observedBytes: nextLineBytes,
            prefix: ownRetainedString(prefixSegments.join(""))
          };
          clearLine();
          discardingOversizedLine = !hasNewline;
          onRejected(rejected);
        } else if (!hasNewline) {
          const pending = detachFrom(segment, input);
          if (!unbounded) {
            rememberPrefix(pending, segmentBytes);
          }
          lineSegments.push(pending);
          lineBytes = nextLineBytes;
          return;
        } else {
          lineSegments.push(segment);
          const line = lineSegments.length === 1 ? lineSegments[0] : lineSegments.join("");
          clearLine();
          if (!/^\s*$/.test(line) && (options.acceptLine?.(line) ?? true)) {
            const text = withoutTerminalEscapePrefix(line);
            let parsed;
            try {
              parsed = JSON.parse(text);
            } catch (error) {
              onRejected({
                kind: "invalid-json",
                line,
                error: error instanceof Error ? error : new Error(String(error))
              });
              continue;
            }
            onRecord(parsed, text);
          }
        }
      }
      if (options.shouldPause?.() && cursor < input.length) {
        retainPausedInput(input.slice(cursor), input);
        return;
      }
    }
  };
  const resume = () => {
    if (options.shouldPause?.() || pendingInput === null && pausedCompleteInputBytes === 0) {
      return;
    }
    const input = pendingInput;
    pendingInput = null;
    if (pausedCompleteInput.length > 0) {
      const queued = pausedCompleteInput;
      pausedCompleteInput = [];
      pausedCompleteInputBytes = 0;
      process2(queued.join(""));
    }
    if (input !== null) {
      if (options.shouldPause?.()) {
        const queuedSuffix = pendingInput;
        pendingInput = null;
        const suffix = `${queuedSuffix ?? ""}${input}`;
        retainPendingSuffix(suffix, suffix);
      } else {
        process2(input);
      }
    }
  };
  return {
    feed(chunk) {
      const hadQueuedRecords = pausedCompleteInputBytes > 0;
      if (hadQueuedRecords) {
        resume();
      }
      const endedPausedSuffix = discardingPausedSuffix;
      if (discardingPausedSuffix) {
        const newlineIndex = chunk.indexOf(`
`);
        if (newlineIndex === -1) {
          return;
        }
        discardingPausedSuffix = false;
        chunk = chunk.slice(newlineIndex + 1);
      }
      if (chunk.length === 0) {
        return;
      }
      if (pendingInput !== null) {
        retainPausedInput(pendingInput + chunk);
        return;
      }
      if ((hadQueuedRecords || endedPausedSuffix) && options.shouldPause?.()) {
        retainPausedInput(chunk);
        return;
      }
      process2(chunk);
    },
    resume,
    takeTail() {
      const tail = discardingOversizedLine || discardingPausedSuffix ? "" : `${lineSegments.join("")}${pendingInput ?? ""}`;
      clearLine();
      pendingInput = null;
      return tail;
    },
    reset() {
      clearLine();
      discardingOversizedLine = false;
      discardingPausedSuffix = false;
      pendingInput = null;
      pausedCompleteInput = [];
      pausedCompleteInputBytes = 0;
      pausedCompleteInputOverflowed = false;
    }
  };
}
function encodeNdjson(msg, maxLineBytes = NDJSON_MAX_LINE_BYTES) {
  const line = JSON.stringify(msg);
  const lineBytes = Buffer.byteLength(line, "utf8");
  if (lineBytes > maxLineBytes) {
    throw new NdjsonLineTooLongError(lineBytes, maxLineBytes);
  }
  return `${line}
`;
}
function createNdjsonParser(onMessage, onError, options = {}) {
  const parser = createIncrementalNdjsonFramer((message) => onMessage(message), (rejected) => {
    onError?.(rejected.kind === "invalid-json" ? rejected.error : new Error(`NDJSON line exceeds max ${rejected.maxLineBytes} bytes (${rejected.observedBytes} bytes received)`));
  }, options);
  return { feed: parser.feed, reset: parser.reset };
}

// src/main/daemon/protocol/daemon-protocol-version.ts
var PROTOCOL_VERSION = 75;
var CLEAN_DISCONNECT_PROTOCOL_VERSION = 24;

// src/main/daemon/protocol/daemon-rpc-contract.ts
var NOTIFY_PREFIX = "notify_";

// src/main/daemon/protocol/daemon-errors.ts
var ATTACH_CANCELED_PREFIX = "Attach canceled for session ";
function isTerminalAttachCanceledMessage(message) {
  return message.startsWith(ATTACH_CANCELED_PREFIX);
}

class DaemonProtocolError extends Error {
  constructor(message) {
    super(message);
    this.name = "DaemonProtocolError";
  }
}

class DaemonConnectionLostError extends DaemonProtocolError {
  constructor(message) {
    super(message);
    this.name = "DaemonConnectionLostError";
  }
}

class DaemonRequestNotWrittenError extends DaemonConnectionLostError {
  constructor() {
    super("Not connected");
    this.name = "DaemonRequestNotWrittenError";
  }
}

class DaemonRequestTimeoutError extends DaemonProtocolError {
  constructor(message) {
    super(message);
    this.name = "DaemonRequestTimeoutError";
  }
}
var DAEMON_UNAVAILABLE_RECONNECT_MESSAGE = "Daemon temporarily unavailable; reconnect";
class SessionNotFoundError extends Error {
  constructor(sessionId) {
    super(`Session not found: ${sessionId}`);
    this.name = "SessionNotFoundError";
  }
}
function decodeDaemonResponseError(message) {
  const prefix = "Session not found: ";
  return message.startsWith(prefix) ? new SessionNotFoundError(message.slice(prefix.length)) : new DaemonProtocolError(message);
}

// src/shared/terminal/pty/lifecycle/pty-write-settlement.ts
var WRITE_ACCEPTED = Object.freeze({ outcome: "accepted" });
function writeRefused(reason) {
  return Object.freeze({ outcome: "refused", reason });
}
function writeUnverifiable(reason, bytesHandedToTransport) {
  return Object.freeze({ outcome: "unverifiable", reason, bytesHandedToTransport });
}

// src/main/daemon/transport/client/daemon-client-socket-connect.ts
import { connect } from "node:net";

// src/main/daemon/endpoint/publication/daemon-socket-endpoint-path.ts
import { lstat, mkdir } from "node:fs/promises";
import { posix } from "node:path";

// src/shared/errors/errno-code.ts
var ERRNO_CODE_PATTERN = /^E[A-Z0-9]{1,15}$/;
function errnoCodeOrUnknown(error) {
  const code = typeof error === "object" && error !== null && "code" in error ? error.code : null;
  return typeof code === "string" && ERRNO_CODE_PATTERN.test(code) ? code : "unknown";
}

// src/main/daemon/endpoint/publication/daemon-private-file-modes.ts
var PRIVATE_DIR_MODE = 448;

// src/main/daemon/endpoint/publication/daemon-socket-endpoint-path.ts
var SHORT_DAEMON_SOCKET_DIR_PREFIX = "/tmp/.orca-daemon-";
async function ensureOwnedPrivateDirAsync(dir, uid) {
  try {
    await mkdir(dir, { mode: PRIVATE_DIR_MODE });
  } catch (error) {
    if (errnoCodeOrUnknown(error) !== "EEXIST") {
      throw error;
    }
  }
  const entry = await lstat(dir);
  if (!entry.isDirectory() || entry.uid !== uid || (entry.mode & 63) !== 0) {
    throw new Error(`${dir} is not a private directory owned by this user`);
  }
}
async function ensureDaemonSocketDirAsync(socketPath, uid = process.getuid?.()) {
  if (uid === undefined || !socketPath.startsWith(`${SHORT_DAEMON_SOCKET_DIR_PREFIX}${uid}/`)) {
    return;
  }
  const runtimeDir = posix.dirname(socketPath);
  await ensureOwnedPrivateDirAsync(posix.dirname(runtimeDir), uid);
  await ensureOwnedPrivateDirAsync(runtimeDir, uid);
}

// src/main/daemon/transport/client/daemon-responsive-deadline.ts
var DEADLINE_TICK_MS = 250;
var LATE_TICK_TOLERANCE_MS = 100;
function startResponsiveDeadline(timeoutMs, onExpire, options = {}) {
  let creditedMs = 0;
  let timer = null;
  const arm = (afterFreeze) => {
    const remainingMs = afterFreeze ? timeoutMs : timeoutMs - creditedMs;
    const delayMs = Math.max(1, Math.min(DEADLINE_TICK_MS, remainingMs));
    const armedAt = performance.now();
    timer = setTimeout(() => {
      timer = null;
      const late = performance.now() - armedAt > delayMs + LATE_TICK_TOLERANCE_MS;
      creditedMs += delayMs;
      if (late || creditedMs < timeoutMs) {
        arm(late);
        return;
      }
      onExpire();
    }, delayMs);
    if (options.unref) {
      timer.unref();
    }
  };
  arm(false);
  return () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  };
}

// src/main/daemon/transport/client/daemon-client-socket-connect.ts
async function connectDaemonSocket(socketPath, timeoutMs) {
  const deadline = performance.now() + timeoutMs;
  await ensureDaemonSocketDirAsync(socketPath);
  return new Promise((resolve, reject) => {
    const socket = connect(socketPath);
    const cleanup = () => {
      cancelDeadline();
      socket.removeListener("connect", onConnect);
      socket.removeListener("error", onError);
    };
    const onConnect = () => {
      cleanup();
      resolve(socket);
    };
    const onError = (err) => {
      cleanup();
      reject(err);
    };
    const cancelDeadline = startResponsiveDeadline(Math.max(1, deadline - performance.now()), () => {
      cleanup();
      socket.destroy();
      reject(new DaemonProtocolError("Connection timed out"));
    });
    socket.on("connect", onConnect);
    socket.on("error", onError);
  });
}
function watchControlSocketBootstrap(socket, connectSocket) {
  const failure = Promise.withResolvers();
  const onClose = () => failure.reject(new DaemonProtocolError("Control socket closed during connection"));
  socket.on("error", failure.reject);
  socket.on("close", onClose);
  const race = (step) => Promise.race([step, failure.promise]);
  return {
    race,
    connect: (socketPath, timeoutMs) => {
      const connecting = connectSocket(socketPath, timeoutMs);
      return race(connecting).catch((error) => {
        connecting.then((late) => late.destroy(), () => {});
        throw error;
      });
    },
    stop: () => {
      socket.off("error", failure.reject);
      socket.off("close", onClose);
    }
  };
}
function armDaemonSocketCloseHandlers(controlSocket, streamSocket, handleClose, drainStream) {
  const handleControlClose = () => drainStream(handleClose);
  controlSocket.on("close", handleControlClose);
  controlSocket.on("error", handleControlClose);
  streamSocket.on("close", handleClose);
  streamSocket.on("error", handleClose);
  return () => {
    controlSocket.off("close", handleControlClose);
    controlSocket.off("error", handleControlClose);
    streamSocket.off("close", handleClose);
    streamSocket.off("error", handleClose);
  };
}
function waitForDaemonConnectionAttempt(attempt, timeoutMs) {
  return new Promise((resolve, reject) => {
    const cancelDeadline = startResponsiveDeadline(timeoutMs, () => {
      reject(new DaemonProtocolError("Connection attempt wait timed out"));
    });
    attempt.then(() => {
      cancelDeadline();
      resolve();
    }, (error) => {
      cancelDeadline();
      reject(error);
    });
  });
}

// src/main/daemon/transport/client/daemon-client-listener-registry.ts
class DaemonClientListeners {
  listeners = [];
  add(listener) {
    this.listeners.push(listener);
    return () => {
      const idx = this.listeners.indexOf(listener);
      if (idx !== -1) {
        this.listeners.splice(idx, 1);
      }
    };
  }
  each(visit) {
    for (const listener of this.listeners) {
      visit(listener);
    }
  }
  eachIsolated(visit) {
    for (const listener of this.listeners) {
      try {
        visit(listener);
      } catch {}
    }
  }
}

// src/main/daemon/transport/framing/daemon-stream-binary-framing.ts
var BINARY_STREAM_FRAMING = "binary-v1";
var EVENT_FRAME = 1;
var DATA_FRAME = 2;
var FRAME_HEADER_BYTES = 5;
var DATA_META_LENGTH_BYTES = 2;
var BINARY_STREAM_MAX_FRAME_BYTES = NDJSON_MAX_LINE_BYTES;
var RELAY_LINE_EVENTS = new Set(["relayData", "relayPending", "relayInitialize", "relayKept"]);
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function decodeDataFrame(body) {
  if (body.length < DATA_META_LENGTH_BYTES) {
    return null;
  }
  const metaEnd = DATA_META_LENGTH_BYTES + body.readUInt16BE(0);
  if (metaEnd > body.length) {
    return null;
  }
  const meta = JSON.parse(body.toString("utf8", DATA_META_LENGTH_BYTES, metaEnd));
  if (!isRecord(meta) || !isRecord(meta.payload)) {
    return null;
  }
  if (meta.event === "data") {
    meta.payload.data = body.toString("utf8", metaEnd);
  } else if (typeof meta.event === "string" && RELAY_LINE_EVENTS.has(meta.event)) {
    meta.payload.line = body.toString("utf8", metaEnd);
  } else {
    return null;
  }
  return meta;
}
function createBinaryStreamFrameReader(onEvent, onFatal, maxFrameBytes = BINARY_STREAM_MAX_FRAME_BYTES) {
  let chunks = [];
  let bufferedBytes = 0;
  let failed = false;
  const contiguousHead = (bytes) => {
    if (chunks[0].length < bytes) {
      chunks = [Buffer.concat(chunks, bufferedBytes)];
    }
    return chunks[0];
  };
  const consume = (head, bytes) => {
    if (head.length === bytes) {
      chunks.shift();
    } else {
      chunks[0] = head.subarray(bytes);
    }
    bufferedBytes -= bytes;
  };
  const ownPendingHead = () => {
    const head = chunks[0];
    if (head && head.buffer.byteLength > Buffer.poolSize && head.length * 2 < head.buffer.byteLength) {
      chunks[0] = Buffer.from(head);
    }
  };
  const deliver = (kind, body) => {
    let event;
    try {
      event = kind === DATA_FRAME ? decodeDataFrame(body) : JSON.parse(body.toString("utf8"));
    } catch {
      return;
    }
    if (isRecord(event) && event.type === "event") {
      onEvent(event);
    }
  };
  return {
    feed(chunk) {
      if (failed || chunk.length === 0) {
        return;
      }
      chunks.push(chunk);
      bufferedBytes += chunk.length;
      while (bufferedBytes >= FRAME_HEADER_BYTES) {
        const header = contiguousHead(FRAME_HEADER_BYTES);
        const kind = header[0];
        const bodyBytes = header.readUInt32BE(1);
        if (kind !== EVENT_FRAME && kind !== DATA_FRAME || bodyBytes > maxFrameBytes) {
          failed = true;
          chunks = [];
          bufferedBytes = 0;
          onFatal(new Error(`Invalid daemon stream frame (kind ${kind}, ${bodyBytes} bytes)`));
          return;
        }
        const frameBytes = FRAME_HEADER_BYTES + bodyBytes;
        if (bufferedBytes < frameBytes) {
          break;
        }
        const head = contiguousHead(frameBytes);
        const body = head.subarray(FRAME_HEADER_BYTES, frameBytes);
        consume(head, frameBytes);
        deliver(kind, body);
      }
      ownPendingHead();
    }
  };
}

// src/shared/terminal/pty/lifecycle/terminal-spawn-error-copy.ts
var PTY_ALLOCATION_HINT = "Your system cannot allocate any more pty devices. Close some terminals you are not using, in Orca or another program, then try again.";
var TERMINAL_PROCESS_LIMIT_HINT = "Your system cannot start another terminal process. Close unused terminals or quit unused processes, then try again.";
var LEGACY_PTY_ALLOCATION_HINT = [
  "Your system cannot allocate any more pty devices.",
  "",
  "Orca requires a pty device to launch a new terminal. This error is usually due to having too many terminal windows or terminal sessions open, either in Orca or another program.",
  "",
  "Free up some pty devices and try again."
].join(`
`);
var LEGACY_TERMINAL_PROCESS_LIMIT_HINT = [
  "Your system cannot start another terminal process.",
  "",
  "This is usually due to having too many terminal sessions or other processes running.",
  "",
  "Close unused terminals or quit unused processes and try again."
].join(`
`);

// src/main/daemon/pty-subprocess/node-pty-error-hints.ts
var NODE_PTY_DIAGNOSTIC_RE = /^node-pty: ([A-Za-z0-9_]+) failed: .*?\(errno (\d+)(?:, [^)]*)?\)/;
var NODE_PTY_DIAGNOSTIC_ANYWHERE_RE = /node-pty: ([A-Za-z0-9_]+) failed: .*?\(errno (\d+)(?:, [^)]*)?\)/;
var RUST_PTY_ALLOC_DIAGNOSTIC_RE = /\b(openpty|dup PTY (?:writer|reader) FD|create (?:PTY wakeup|exec error) pipe) failed: .*?\(os error (\d+)\)/;
var RUST_PTY_SPAWN_DIAGNOSTIC_RE = /\bspawn_command failed for '[^']*'(?: \([^)]*\))?: .*?\(os error (\d+)\)/;
var GENERIC_PTY_ALLOCATION_RE = /\b(?:openpty|forkpty)\(3\) failed\b/i;
var PTY_ALLOCATION_STEPS = new Set([
  "posix_openpt",
  "grantpt",
  "unlockpt",
  "ioctl_TIOCPTYGNAME",
  "open_slave",
  "openpty",
  "dup_pty_fd",
  "wakeup_pipe"
]);
var RESOURCE_EXHAUSTION_ERRNOS = new Set([
  6,
  11,
  12,
  23,
  24,
  35
]);
function parseNodePtyDiagnostic(message) {
  const match = NODE_PTY_DIAGNOSTIC_RE.exec(message) ?? NODE_PTY_DIAGNOSTIC_ANYWHERE_RE.exec(message);
  if (match) {
    return {
      step: match[1],
      errno: Number(match[2])
    };
  }
  const rustAlloc = RUST_PTY_ALLOC_DIAGNOSTIC_RE.exec(message);
  if (rustAlloc) {
    const rawStep = rustAlloc[1];
    const step = rawStep === "openpty" ? "openpty" : rawStep.startsWith("dup PTY") ? "dup_pty_fd" : "wakeup_pipe";
    return { step, errno: Number(rustAlloc[2]) };
  }
  const rustSpawn = RUST_PTY_SPAWN_DIAGNOSTIC_RE.exec(message);
  if (rustSpawn) {
    return { step: "rust_spawn_command", errno: Number(rustSpawn[1]) };
  }
  return null;
}
function getNodePtyRecoveryHint(diagnostic) {
  if (diagnostic.step === "posix_spawn" && diagnostic.errno === 2) {
    return "Daemon's node-pty install is gone (worktree deleted?). Restart Orca.";
  }
  if (PTY_ALLOCATION_STEPS.has(diagnostic.step) && RESOURCE_EXHAUSTION_ERRNOS.has(diagnostic.errno)) {
    return PTY_ALLOCATION_HINT;
  }
  if ((diagnostic.step === "posix_spawn" || diagnostic.step === "rust_spawn_command") && RESOURCE_EXHAUSTION_ERRNOS.has(diagnostic.errno)) {
    return TERMINAL_PROCESS_LIMIT_HINT;
  }
  return null;
}
function hasPtyAllocationHint(message) {
  return message.startsWith(PTY_ALLOCATION_HINT) || message.startsWith(LEGACY_PTY_ALLOCATION_HINT);
}
function addNodePtyRecoveryHint(message) {
  const diagnostic = parseNodePtyDiagnostic(message);
  if (!diagnostic) {
    if (GENERIC_PTY_ALLOCATION_RE.test(message) && !hasPtyAllocationHint(message)) {
      return `${PTY_ALLOCATION_HINT}
${message}`;
    }
    return message;
  }
  const hint = getNodePtyRecoveryHint(diagnostic);
  if (!hint || message.startsWith(hint) || hint === PTY_ALLOCATION_HINT && hasPtyAllocationHint(message) || hint === TERMINAL_PROCESS_LIMIT_HINT && message.startsWith(LEGACY_TERMINAL_PROCESS_LIMIT_HINT)) {
    return message;
  }
  const separator = hint === PTY_ALLOCATION_HINT || hint === TERMINAL_PROCESS_LIMIT_HINT ? `
` : " ";
  return `${hint}${separator}${message}`;
}

// src/main/daemon/transport/client/daemon-client-hello-handshake.ts
var REQUEST_BINARY_STREAM_BY_DEFAULT = process.env.ORCA_DAEMON_BINARY_STREAM !== "0";

class DaemonHelloTimeoutError extends DaemonProtocolError {
}
function sendDaemonHello(request) {
  const { socket, token, role, timeoutMs, protocolVersion, clientId } = request;
  const requestBinaryStream = role === "stream" && (request.requestBinaryStream ?? REQUEST_BINARY_STREAM_BY_DEFAULT);
  return new Promise((resolve, reject) => {
    const hello = {
      type: "hello",
      version: protocolVersion,
      token,
      clientId,
      role,
      ...request.frontConnectionId !== undefined ? { frontConnectionId: request.frontConnectionId } : {},
      ...requestBinaryStream ? { streamFraming: BINARY_STREAM_FRAMING } : {},
      ...role === "control" ? { windowsProviderRelay: true } : {}
    };
    const chunks = [];
    let bufferedBytes = 0;
    let settled = false;
    let cancelDeadline = null;
    const cleanup = () => {
      cancelDeadline?.();
      cancelDeadline = null;
      socket.removeListener("data", onData);
      socket.removeListener("error", onError);
      socket.removeListener("close", onClose);
    };
    const finish = (error, outcome) => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      if (error || !outcome) {
        reject(error ?? new DaemonProtocolError("Invalid hello response"));
        return;
      }
      resolve(outcome);
    };
    const onData = (chunk) => {
      const newlineIdx = chunk.indexOf(10);
      const lineBytes = bufferedBytes + (newlineIdx === -1 ? chunk.length : newlineIdx);
      if (lineBytes > NDJSON_MAX_LINE_BYTES) {
        finish(new DaemonProtocolError("Hello response exceeds maximum line size"));
        socket.destroy();
        return;
      }
      if (newlineIdx === -1) {
        chunks.push(chunk);
        bufferedBytes = lineBytes;
        return;
      }
      socket.pause();
      chunks.push(chunk.subarray(0, newlineIdx));
      const line = Buffer.concat(chunks, lineBytes).toString("utf8");
      const remainder = chunk.subarray(newlineIdx + 1);
      try {
        const response = JSON.parse(line);
        if (response.ok) {
          const identity = parseDaemonEndpointIdentity(response.daemonIdentity);
          if (protocolVersion >= CLEAN_DISCONNECT_PROTOCOL_VERSION && identity === null || response.daemonIdentity !== undefined && identity === null) {
            finish(new DaemonProtocolError("Invalid daemon identity"));
            return;
          }
          const streamFraming = requestBinaryStream && response.streamFraming === BINARY_STREAM_FRAMING ? BINARY_STREAM_FRAMING : "ndjson";
          const resizeModel = typeof response.resizeModel === "string" && response.resizeModel.length > 0 ? response.resizeModel : null;
          finish(undefined, {
            identity,
            streamFraming,
            resizeModel,
            capabilities: {
              visibleProjectionSnapshots: role === "control" && response.visibleProjectionSnapshots === true,
              inputFocusClaim: role === "control" && response.inputFocusClaim === true
            },
            remainder
          });
        } else {
          finish(new DaemonProtocolError(addNodePtyRecoveryHint(response.error ?? "Hello rejected")));
        }
      } catch {
        finish(new DaemonProtocolError("Invalid hello response"));
      }
    };
    const onError = (error) => finish(error);
    const onClose = () => finish(new DaemonProtocolError("Connection closed before hello response"));
    cancelDeadline = startResponsiveDeadline(timeoutMs, () => {
      finish(new DaemonHelloTimeoutError("Hello response timed out"));
      socket.destroy();
    });
    socket.on("data", onData);
    socket.on("error", onError);
    socket.on("close", onClose);
    socket.write(encodeNdjson(hello));
  });
}
function parseDaemonEndpointIdentity(value) {
  if (!value || typeof value !== "object") {
    return null;
  }
  const identity = value;
  if (!Number.isSafeInteger(identity.pid) || identity.pid <= 0 || typeof identity.startedAtMs !== "number" || !Number.isFinite(identity.startedAtMs) || identity.startedAtMs <= 0 || typeof identity.launchNonce !== "string" || identity.launchNonce.length === 0) {
    return null;
  }
  return {
    ...identity.providerSpawn === true ? { providerSpawn: true } : {},
    ...identity.providerRelay === true ? { providerRelay: true } : {},
    ...identity.providerRelay === true && identity.providerRelayKeep === true ? { providerRelayKeep: true } : {},
    ...identity.providerRelayAcks === true ? { providerRelayAcks: true } : {},
    ...identity.providerRelay === true && identity.providerRelayTypedDialogs === true ? { providerRelayTypedDialogs: true } : {},
    ...identity.providerRelay === true && identity.providerRelayUnendableCap === true ? { providerRelayUnendableCap: true } : {},
    ...identity.toolRelayFront === true ? { toolRelayFront: true } : {},
    ...identity.shellStartupPlan === true ? { shellStartupPlan: true } : {},
    ...identity.retainedForChats === true ? { retainedForChats: true } : {},
    ...identity.windowsReleasableHostJob === true ? { windowsReleasableHostJob: true } : {},
    pid: identity.pid,
    startedAtMs: identity.startedAtMs,
    launchNonce: identity.launchNonce,
    ...typeof identity.entryPath === "string" && identity.entryPath.length > 0 ? { entryPath: identity.entryPath } : {},
    ...typeof identity.appVersion === "string" && identity.appVersion.length > 0 ? { appVersion: identity.appVersion } : {},
    ...typeof identity.spawnerExecPath === "string" && identity.spawnerExecPath.length > 0 ? { spawnerExecPath: identity.spawnerExecPath } : {},
    ...typeof identity.launchSocketPath === "string" && identity.launchSocketPath.length > 0 ? { launchSocketPath: identity.launchSocketPath } : {},
    ...typeof identity.launchTokenPath === "string" && identity.launchTokenPath.length > 0 ? { launchTokenPath: identity.launchTokenPath } : {}
  };
}
function sameDaemonIdentity(left, right) {
  return left === null && right === null || left !== null && right !== null && left.pid === right.pid && left.startedAtMs === right.startedAtMs && left.launchNonce === right.launchNonce;
}

// src/shared/terminal/pty/lifecycle/terminal-start-failure.ts
function parseTerminalStartFailure(value) {
  if (typeof value !== "object" || value === null || !("cause" in value)) {
    return;
  }
  const cause = value.cause;
  if (typeof cause !== "object" || cause === null || !("kind" in cause) || cause.kind !== "exited" || !("exitCode" in cause) || typeof cause.exitCode !== "number" || !Number.isFinite(cause.exitCode) || cause.exitCode <= 0 || !("initialOutputDiagnostic" in cause) || cause.initialOutputDiagnostic !== "git-bash-console-capacity") {
    return;
  }
  return {
    cause: {
      kind: "exited",
      exitCode: cause.exitCode,
      initialOutputDiagnostic: cause.initialOutputDiagnostic
    },
    ..."incarnationId" in value && typeof value.incarnationId === "string" ? { incarnationId: value.incarnationId } : {}
  };
}
function terminalStartError(message, cause, incarnationId) {
  return Object.assign(new Error(message), { terminalStartFailure: { cause, incarnationId } });
}

// src/main/daemon/transport/client/daemon-client-pending-requests.ts
class DaemonPendingRequests {
  requests = new Map;
  get size() {
    return this.requests.size;
  }
  add(id, pending) {
    this.requests.set(id, pending);
  }
  drop(id) {
    this.requests.delete(id);
  }
  settle(response) {
    if (response.id) {
      const pending = this.requests.get(response.id);
      if (pending) {
        this.requests.delete(response.id);
        pending.cancelDeadline();
        if (response.ok) {
          pending.resolve(response.payload);
        } else {
          const failure = parseTerminalStartFailure(response.terminalStartFailure);
          const decoded = failure ? terminalStartError(response.error, failure.cause, failure.incarnationId) : decodeDaemonResponseError(response.error);
          pending.reject(decoded instanceof DaemonProtocolError ? new DaemonProtocolError(addNodePtyRecoveryHint(response.error)) : decoded);
        }
      }
    }
  }
  rejectAll(reason) {
    for (const [id, pending] of this.requests) {
      pending.cancelDeadline();
      pending.reject(new DaemonConnectionLostError(reason));
      this.requests.delete(id);
    }
  }
}

// src/main/daemon/transport/client/daemon-client-ndjson-readers.ts
import { StringDecoder } from "node:string_decoder";

// src/shared/concurrency/event-loop-yield.ts
var pendingRendererYields = new Map;
var nextRendererYieldId = 0;
var rendererYieldChannel = null;
function isVitestEnvironment() {
  return typeof process !== "undefined" && process.env?.VITEST === "true";
}
function getRendererYieldChannel() {
  if (!rendererYieldChannel) {
    rendererYieldChannel = new globalThis.MessageChannel;
    rendererYieldChannel.port1.onmessage = (event) => {
      const yieldId = event.data;
      const resolve = typeof yieldId === "number" ? pendingRendererYields.get(yieldId) : undefined;
      if (!resolve) {
        return;
      }
      pendingRendererYields.delete(yieldId);
      resolve();
    };
  }
  return rendererYieldChannel;
}
function yieldToEventLoop() {
  return new Promise((resolve) => {
    if (isVitestEnvironment()) {
      globalThis.setTimeout(resolve, 0);
      return;
    }
    const setImmediate = globalThis.setImmediate;
    if (typeof window === "undefined" && setImmediate) {
      setImmediate(resolve);
      return;
    }
    if (typeof globalThis.MessageChannel === "function") {
      const yieldId = nextRendererYieldId;
      nextRendererYieldId += 1;
      pendingRendererYields.set(yieldId, resolve);
      getRendererYieldChannel().port2.postMessage(yieldId);
      return;
    }
    globalThis.setTimeout(resolve, 0);
  });
}

// src/main/daemon/transport/framing/daemon-stream-ingest-turn-bound.ts
var STREAM_INGEST_TURN_BYTES = 64 * 1024;
function attachTurnBoundedSocketReader(socket, consume, remainder) {
  let turnBytes = 0;
  let turnEndPending = false;
  let paused = false;
  let detached = false;
  let consumedBytes = 0;
  let drainWaiters = [];
  const releaseDrainWaiters = () => {
    if (drainWaiters.length === 0) {
      return;
    }
    const ready = drainWaiters.filter((waiter) => consumedBytes >= waiter.untilBytes);
    if (ready.length === 0) {
      return;
    }
    drainWaiters = drainWaiters.filter((waiter) => !ready.includes(waiter));
    for (const waiter of ready) {
      waiter.done();
    }
  };
  const endTurn = () => {
    turnEndPending = false;
    turnBytes = 0;
    if (paused && !detached) {
      paused = false;
      socket.resume();
    }
  };
  const onData = (chunk) => {
    turnBytes += chunk.length;
    if (!turnEndPending) {
      turnEndPending = true;
      yieldToEventLoop().then(endTurn);
    }
    if (turnBytes >= STREAM_INGEST_TURN_BYTES && !paused) {
      paused = true;
      socket.pause();
    }
    consume(chunk);
    consumedBytes += chunk.length;
    releaseDrainWaiters();
  };
  socket.on("data", onData);
  socket.resume();
  if (remainder.length > 0) {
    onData(remainder);
  }
  return {
    detach: () => {
      detached = true;
      drainWaiters = [];
      socket.off("data", onData);
    },
    drainBuffered: (done) => {
      if (detached || socket.destroyed || socket.readableLength === 0) {
        done();
        return;
      }
      drainWaiters.push({ untilBytes: consumedBytes + socket.readableLength, done });
    }
  };
}

// src/main/daemon/transport/client/daemon-client-ndjson-readers.ts
function attachControlResponseReader(socket, onResponse, remainder = Buffer.alloc(0)) {
  const decoder = new StringDecoder("utf8");
  const parser = createNdjsonParser((msg) => onResponse(msg), () => {});
  const onData = (chunk) => parser.feed(decoder.write(chunk));
  socket.on("data", onData);
  onData(remainder);
  socket.resume();
  return () => socket.off("data", onData);
}
function attachStreamEventReader(socket, { streamFraming, remainder }, onEvent) {
  if (streamFraming === BINARY_STREAM_FRAMING) {
    const reader = createBinaryStreamFrameReader(onEvent, (error) => socket.destroy(error));
    return attachTurnBoundedSocketReader(socket, (chunk) => reader.feed(chunk), remainder);
  }
  const decoder = new StringDecoder("utf8");
  const parser = createNdjsonParser((msg) => {
    const event = msg;
    if (event.type === "event") {
      onEvent(event);
    }
  }, () => {});
  return attachTurnBoundedSocketReader(socket, (chunk) => parser.feed(decoder.write(chunk)), remainder);
}

// src/main/daemon/transport/client/daemon-client-notify-settlement.ts
async function writeNotifyWithSettlement(request) {
  const { socket, message, timeoutMs, onUndeliverable } = request;
  let encoded;
  try {
    encoded = encodeNdjson(message);
  } catch {
    return writeRefused("encode_failed");
  }
  return await new Promise((resolve) => {
    let settled = false;
    const settle = (settlement) => {
      if (settled) {
        return;
      }
      settled = true;
      cancelDeadline();
      resolve(settlement);
    };
    const disconnectAndSettle = (settlement) => {
      if (settled) {
        return;
      }
      settle(settlement);
      try {
        onUndeliverable();
      } catch (error) {
        console.warn("[daemon] Write recovery notification failed:", error);
      }
    };
    const cancelDeadline = startResponsiveDeadline(timeoutMs, () => disconnectAndSettle(writeUnverifiable("settlement_timeout", true)));
    try {
      socket.write(encoded, (error) => error ? disconnectAndSettle(writeUnverifiable("transport_settlement_lost", true)) : settle(WRITE_ACCEPTED));
    } catch {
      disconnectAndSettle(writeUnverifiable("endpoint_write_threw", true));
    }
  });
}

// src/main/daemon/transport/client/daemon-client-rpc-request.ts
function wedgedDaemonError(requestError, cancelError) {
  if (!(requestError instanceof DaemonRequestTimeoutError) || !(cancelError instanceof DaemonRequestTimeoutError)) {
    return null;
  }
  const wedged = new DaemonRequestTimeoutError(DAEMON_UNAVAILABLE_RECONNECT_MESSAGE);
  wedged.cause = requestError;
  return wedged;
}
function requestDaemonRpc(opts) {
  const { payload, type } = opts;
  const createTimeoutError = () => new DaemonRequestTimeoutError(`Request ${type} timed out after ${opts.timeoutMs}ms`);
  const createSessionId = type === "createOrAttach" && payload !== null && typeof payload === "object" && "sessionId" in payload ? payload.sessionId : null;
  const requestPayload = type === "createOrAttach" && payload !== null && typeof payload === "object" ? {
    ...payload,
    cancelAfterMs: Math.max(1, opts.timeoutMs + opts.unmatchedCancelGraceMs)
  } : payload;
  const encoded = encodeNdjson({
    id: opts.id,
    type,
    ...requestPayload !== undefined ? { payload: requestPayload } : {}
  });
  const clientDeadlineMs = performance.now() + opts.timeoutMs;
  return new Promise((resolve, reject) => {
    let sent = false;
    let cancellationStarted = false;
    let settled = false;
    let cancelUnmatchedGrace = null;
    let cancellationError = null;
    const removeAbortListener = () => opts.signal?.removeEventListener("abort", onAbort);
    const clearTimers = () => {
      cancelDeadline();
      cancelUnmatchedGrace?.();
      cancelUnmatchedGrace = null;
    };
    const rejectAndDrop = (error) => {
      if (settled) {
        return;
      }
      settled = true;
      opts.pendingRequests.drop(opts.id);
      removeAbortListener();
      clearTimers();
      reject(error);
    };
    const cancelInspection = () => {
      if (!sent || type !== "inspectProcess" || opts.socket.destroyed) {
        return;
      }
      try {
        opts.socket.write(encodeNdjson({
          id: `${NOTIFY_PREFIX}${opts.id}`,
          type: "cancelProcessInspection",
          payload: { requestId: opts.id }
        }));
      } catch {}
    };
    const awaitLateResponseThenReject = (error) => {
      if (settled || cancelUnmatchedGrace) {
        return;
      }
      cancelUnmatchedGrace = startResponsiveDeadline(opts.unmatchedCancelGraceMs, () => rejectAndDrop(error), { unref: true });
    };
    const cancelCreate = (error) => {
      if (cancellationStarted) {
        return;
      }
      cancellationStarted = true;
      cancellationError = error;
      cancelDeadline();
      if (!sent || typeof createSessionId !== "string") {
        rejectAndDrop(error);
        return;
      }
      opts.settleCreateCancellation(createSessionId, opts.id).then((result) => {
        if (result.canceled) {
          rejectAndDrop(error);
          return;
        }
        awaitLateResponseThenReject(error);
      }).catch((cancelError) => {
        if (settled) {
          return;
        }
        if (cancelError instanceof DaemonConnectionLostError) {
          opts.onCreateCancellationFailure();
          return;
        }
        awaitLateResponseThenReject(wedgedDaemonError(error, cancelError) ?? error);
      });
    };
    const cancelDeadline = startResponsiveDeadline(opts.timeoutMs, () => {
      const error = createTimeoutError();
      if (typeof createSessionId === "string") {
        cancelCreate(error);
      } else {
        cancelInspection();
        rejectAndDrop(error);
      }
    });
    const onAbort = () => {
      removeAbortListener();
      cancelInspection();
      cancelCreate(new Error("client_disconnected"));
    };
    opts.pendingRequests.add(opts.id, {
      resolve: (value) => {
        settled = true;
        removeAbortListener();
        clearTimers();
        resolve(value);
      },
      reject: (error) => {
        settled = true;
        removeAbortListener();
        clearTimers();
        reject(isTerminalAttachCanceledMessage(error.message) ? cancellationError ?? (type === "createOrAttach" && performance.now() >= clientDeadlineMs ? createTimeoutError() : error) : error);
      },
      cancelDeadline
    });
    opts.signal?.addEventListener("abort", onAbort, { once: true });
    if (opts.signal?.aborted) {
      onAbort();
      return;
    }
    try {
      opts.socket.write(encoded);
      sent = true;
    } catch (err) {
      rejectAndDrop(new DaemonConnectionLostError(err instanceof Error ? err.message : String(err)));
    }
  });
}

// src/main/daemon/transport/client/daemon-client.ts
var CONNECT_TIMEOUT_MS = 5000;
var CONNECTION_ATTEMPT_WAIT_MS = CONNECT_TIMEOUT_MS * 4;
var REQUEST_TIMEOUT_MS = 30000;
var NOTIFY_SETTLEMENT_TIMEOUT_MS = 5000;

class DaemonClient {
  socketPath;
  tokenPath;
  protocolVersion;
  clientId = randomUUID();
  checkControlIdentity;
  controlSocket = null;
  streamSocket = null;
  connected = false;
  disconnectArmed = false;
  connectionGeneration = 0;
  connectingPromise = null;
  connectionAttemptGeneration = 0;
  daemonIdentity = null;
  lastHelloDaemonIdentity = null;
  authenticatedStartKey = null;
  daemonResizeModel;
  controlCapabilities = null;
  observedAuthenticatedDisconnect = false;
  pendingRequests = new DaemonPendingRequests;
  eventListeners = new DaemonClientListeners;
  disconnectedListeners = new DaemonClientListeners;
  connectionClosedListeners = new DaemonClientListeners;
  legacyReleaseListeners = new Set;
  connectedListeners = new DaemonClientListeners;
  requestCounter = 0;
  cleanupSocketListeners = null;
  constructor(opts) {
    this.socketPath = opts.socketPath;
    this.tokenPath = opts.tokenPath;
    this.protocolVersion = opts.protocolVersion ?? PROTOCOL_VERSION;
    this.checkControlIdentity = opts.assertControlIdentity;
  }
  isConnected() {
    return this.connected;
  }
  getDaemonIdentity() {
    return this.daemonIdentity ? { ...this.daemonIdentity } : null;
  }
  getLastHelloDaemonIdentity() {
    return this.lastHelloDaemonIdentity ? { ...this.lastHelloDaemonIdentity } : null;
  }
  getLastAuthenticatedConnectionGeneration() {
    return this.connectionGeneration;
  }
  getAuthenticatedConnectionGeneration() {
    return this.daemonIdentity ? this.connectionGeneration : null;
  }
  deriveStartKey(purpose) {
    const key = this.connected ? this.authenticatedStartKey : null;
    return derivePurposeStartKey(key, this.daemonIdentity?.launchNonce, purpose);
  }
  getDaemonResizeModel = () => this.daemonResizeModel;
  supportsVisibleProjectionSnapshot = () => this.controlCapabilities?.visibleProjectionSnapshots === true;
  supportsInputFocusClaim = () => this.controlCapabilities?.inputFocusClaim === true;
  hasObservedAuthenticatedDisconnect = () => this.observedAuthenticatedDisconnect;
  async ensureConnected() {
    return this.ensureConnectedWithTimeout(CONNECT_TIMEOUT_MS, false);
  }
  async ensureConnectedWithin(timeoutMs) {
    return this.ensureConnectedWithTimeout(timeoutMs, true);
  }
  async ensureConnectedWithTimeout(timeoutMs, sharedBudget) {
    if (this.connected) {
      return;
    }
    if (this.connectingPromise) {
      const waiterTimeoutMs = sharedBudget ? timeoutMs : CONNECTION_ATTEMPT_WAIT_MS;
      return waitForDaemonConnectionAttempt(this.connectingPromise, waiterTimeoutMs);
    }
    this.connectingPromise = this.doConnect(timeoutMs, sharedBudget);
    try {
      await this.connectingPromise;
    } finally {
      this.connectingPromise = null;
    }
  }
  async doConnect(timeoutMs, sharedBudget) {
    const attemptGeneration = this.connectionAttemptGeneration;
    const hello = {
      token: readDaemonClientToken(this.tokenPath),
      protocolVersion: this.protocolVersion,
      clientId: this.clientId
    };
    const deadlineMs = Date.now() + timeoutMs;
    const remainingMs = () => sharedBudget ? Math.max(1, deadlineMs - Date.now()) : timeoutMs;
    const sendHello = (socket, role) => sendDaemonHello({ ...hello, socket, role, timeoutMs: remainingMs() });
    const pendingListenerCleanups = [];
    const cleanupPendingListeners = () => pendingListenerCleanups.splice(0).forEach((fn) => fn());
    try {
      const pendingControlSocket = await connectDaemonSocket(this.socketPath, remainingMs());
      this.assertConnectionAttemptCurrent(attemptGeneration, pendingControlSocket);
      this.controlSocket = pendingControlSocket;
      const controlHello = await sendHello(pendingControlSocket, "control");
      this.assertConnectionAttemptCurrent(attemptGeneration, this.controlSocket);
      this.checkControlIdentity?.(controlHello.identity);
      pendingListenerCleanups.push(attachControlResponseReader(this.controlSocket, (r) => this.pendingRequests.settle(r), controlHello.remainder));
      const controlBootstrap = watchControlSocketBootstrap(this.controlSocket, connectDaemonSocket);
      pendingListenerCleanups.push(controlBootstrap.stop);
      const pendingStreamSocket = await controlBootstrap.connect(this.socketPath, remainingMs());
      this.assertConnectionAttemptCurrent(attemptGeneration, pendingStreamSocket);
      this.streamSocket = pendingStreamSocket;
      const streamHello = await controlBootstrap.race(sendHello(pendingStreamSocket, "stream"));
      this.assertConnectionAttemptCurrent(attemptGeneration, this.streamSocket);
      if (!sameDaemonIdentity(controlHello.identity, streamHello.identity)) {
        this.checkControlIdentity?.(streamHello.identity);
        throw new DaemonProtocolError("Daemon identity changed during connection");
      }
      const identity = controlHello.identity;
      if (identity && streamHello.identity?.retainedForChats) {
        identity.retainedForChats = true;
      }
      const streamReader = attachStreamEventReader(this.streamSocket, streamHello, (ev) => {
        if (ev.event === "retainedForChats" && identity) {
          identity.retainedForChats = true;
          if (this.daemonIdentity === identity) {
            this.legacyReleaseListeners.forEach((notify) => notify(true));
          }
        }
        this.eventListeners.each((listener) => listener(ev));
      });
      pendingListenerCleanups.push(streamReader.detach);
      this.assertConnectionAttemptCurrent(attemptGeneration);
      this.authenticatedStartKey = replaceAuthenticatedStartBaseKey(this.authenticatedStartKey, hello.token, identity?.launchNonce);
      this.connected = true;
      this.observedAuthenticatedDisconnect = false;
      this.daemonIdentity = identity;
      this.lastHelloDaemonIdentity = identity ? { ...identity } : this.lastHelloDaemonIdentity;
      this.daemonResizeModel = controlHello.resizeModel;
      this.controlCapabilities = controlHello.capabilities;
      this.disconnectArmed = true;
      const gen = ++this.connectionGeneration;
      pendingListenerCleanups.push(armDaemonSocketCloseHandlers(this.controlSocket, this.streamSocket, () => this.handleDisconnect(gen), streamReader.drainBuffered));
      controlBootstrap.stop();
      this.cleanupSocketListeners = cleanupPendingListeners;
      this.connectedListeners.eachIsolated((listener) => listener());
      if (identity?.retainedForChats) {
        this.legacyReleaseListeners.forEach((notify) => notify(true));
      }
    } catch (error) {
      cleanupPendingListeners();
      this.resetTransport();
      throw error;
    }
  }
  async request(type, payload, timeoutMs = REQUEST_TIMEOUT_MS, signal) {
    if (!this.connected || !this.controlSocket) {
      throw new DaemonRequestNotWrittenError;
    }
    const generation = this.connectionGeneration;
    return requestDaemonRpc({
      socket: this.controlSocket,
      pendingRequests: this.pendingRequests,
      id: `req-${++this.requestCounter}`,
      type,
      payload,
      timeoutMs,
      ...signal ? { signal } : {},
      unmatchedCancelGraceMs: NOTIFY_SETTLEMENT_TIMEOUT_MS,
      onCreateCancellationFailure: () => this.handleDisconnect(generation),
      settleCreateCancellation: (sessionId, requestId) => this.request("cancelCreateOrAttach", { sessionId, requestId }, NOTIFY_SETTLEMENT_TIMEOUT_MS)
    });
  }
  notify(type, payload) {
    if (!this.connected || !this.controlSocket) {
      return false;
    }
    const id = `${NOTIFY_PREFIX}${++this.requestCounter}`;
    const msg = { id, type, ...payload !== undefined ? { payload } : {} };
    try {
      this.controlSocket.write(encodeNdjson(msg));
      return true;
    } catch {
      return false;
    }
  }
  async notifyWithSettlement(type, payload, timeoutMs = NOTIFY_SETTLEMENT_TIMEOUT_MS) {
    if (!this.connected || !this.controlSocket) {
      return writeRefused("endpoint_disconnected");
    }
    const id = `${NOTIFY_PREFIX}${++this.requestCounter}`;
    const socket = this.controlSocket;
    const generation = this.connectionGeneration;
    return await writeNotifyWithSettlement({
      socket,
      message: { id, type, ...payload !== undefined ? { payload } : {} },
      timeoutMs,
      onUndeliverable: () => {
        if (this.controlSocket === socket && this.connectionGeneration === generation) {
          this.handleDisconnect(generation);
        }
      }
    });
  }
  onEvent = (listener) => this.eventListeners.add(listener);
  onDisconnected = (listener) => this.disconnectedListeners.add(listener);
  onConnectionClosed = (listener) => this.connectionClosedListeners.add(listener);
  disconnect = () => this.resetTransport(true);
  assertConnectionAttemptCurrent(attemptGeneration, socket) {
    if (attemptGeneration === this.connectionAttemptGeneration) {
      return;
    }
    socket?.destroy();
    throw new DaemonProtocolError("Disconnected");
  }
  handleDisconnect(generation) {
    if (!this.disconnectArmed || generation !== this.connectionGeneration) {
      return;
    }
    this.observedAuthenticatedDisconnect ||= this.daemonIdentity !== null;
    this.daemonResizeModel = null;
    this.resetTransport(false);
    this.disconnectedListeners.each((listener) => listener());
  }
  resetTransport(explicit) {
    this.disconnectArmed = false;
    this.connected = false;
    this.daemonIdentity = null;
    this.authenticatedStartKey = clearStartKey(this.authenticatedStartKey);
    this.controlCapabilities = null;
    if (explicit !== undefined) {
      this.connectionAttemptGeneration++;
      this.cleanupSocketListeners?.();
      this.cleanupSocketListeners = null;
      this.pendingRequests.rejectAll(explicit ? "Disconnected" : "Connection lost");
    }
    this.controlSocket?.destroy();
    this.streamSocket?.destroy();
    this.controlSocket = null;
    this.streamSocket = null;
    if (explicit !== undefined) {
      this.connectionClosedListeners.eachIsolated((listener) => listener(explicit));
    }
  }
}



import { spawn } from "node:child_process"; import fs from "node:fs"; import { randomUUID as ru } from "node:crypto";
// lab.mjs N out ; ARMS=name=kind:path[+env],...  kind n|a|b ; MODES=bulk,type,cc,mem
const [, , N, out] = process.argv, W = process.env.HOME + "/.cache/bunaot-appimage", APP = W + "/deb/opt/Orca", R = APP + "/resources", G = W + "/gen", sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const EN0 = R + "/app.asar.unpacked/out/main/daemon-entry.js", MODES = new Set((process.env.MODES || "bulk,type,cc,mem").split(",")), CC = +(process.env.CC || 25), SIZES = (process.env.SIZES || "1m,8m,23m").split(","), HD = process.env.HD || W + "/h/lab";
const ARMS = process.env.ARMS.split(",").map((s) => { const [name, rest] = s.split("="), [kind, path] = rest.split(":"); return { name, kind, path: path?.startsWith("/") ? path : W + "/ddrt/" + path, env: (process.env["E_" + name] || "").split(";").filter(Boolean).map((x) => x.split("::")) } });
const KINDS = (process.env.KINDS || "plain,colour,redraw,unicode,long").split(",");
const cpu = (p) => { const f = fs.readFileSync(`/proc/${p}/stat`, "utf8").split(") ")[1].split(" "); return (+f[11] + +f[12]) * 10 }, q = (a, p) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))];
const load = () => +fs.readFileSync("/proc/loadavg", "utf8").split(" ")[0];
const mem = (p) => { const s = fs.readFileSync(`/proc/${p}/smaps_rollup`, "utf8"), g = (k) => +s.match(new RegExp("^" + k + ":\\s+(\\d+)", "m"))[1] / 1024; return { pss: g("Pss"), pd: g("Private_Dirty") + g("Swap"), clean: g("Private_Clean") } };
for (let i = 0; i < +N; i++) for (let j = 0; j < ARMS.length; j++) {
  const A0 = ARMS[(i % 2 ? ARMS.length - 1 - j + i : j + i) % ARMS.length], arm = A0.name;
  const d = HD; fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d + "/daemon", { recursive: true, mode: 0o700 });
  const S = d + "/daemon/d.sock", T = d + "/daemon/d.token", EN = A0.kind === "n" && !A0.path.endsWith("released") ? A0.path + "/daemon-entry.js" : EN0, a = ["--socket", S, "--token", T, "--pid-record", d + "/daemon/d.pid", "--launch-nonce", ru(), "--entry-path", EN, "--app-version", "1.4.320", "--spawner-exec-path", APP + "/orca-ide"];
  const env = { HOME: d, PATH: "/usr/bin:/bin", LANG: "en_US.UTF-8", SHELL: "/bin/bash", ORCA_USER_DATA_PATH: d, MALLOC_ARENA_MAX: "2", ELECTRON_RUN_AS_NODE: "1", ORCA_TELEMETRY_DISABLED: "1", DO_NOT_TRACK: "1", ORCA_TERMINAL_HOST_BIN: R + "/bin/orca-terminal-host", ORCA_APP_RESOURCES_PATH: R };
  if (A0.kind !== "n") env.BUN_OPTIONS = "--smol"; if (A0.kind === "a") env.BUN_JSC_forceRAMSize = "134217728";
  const pin = A0.env.find((x) => x[0] === "PIN")?.[1]; for (const [k, v] of A0.env) if (k !== "PIN") env[k] = v;
  const bin = A0.kind === "n" ? APP + "/orca-ide" : A0.path + (A0.kind === "a" ? "/orca-daemon-runtime" : "/orca-runtime");
  const c = spawn(pin ? "/usr/bin/taskset" : bin, [...(pin ? ["-c", pin, bin] : []), ...(A0.kind === "n" ? ["--max-semi-space-size=4", EN, ...a] : ["--orca-internal-child", "daemon-entry", ...a])], { cwd: d, env, detached: true, stdio: ["ignore", "ignore", "pipe", "ipc"] });
  let err = ""; c.stderr.on("data", (b) => (err += b)); const t0 = performance.now();
  await new Promise((r, j) => { c.on("message", (m) => m.type === "ready" && r()); c.on("exit", (x) => j(new Error("exit " + x + err))) });
  const rec = { i, arm, load: load(), ready: performance.now() - t0, cells: {} }; const cl = new DaemonClient({ socketPath: S, tokenPath: T }); await cl.ensureConnected();
  const on = {}; cl.onEvent((e) => { if (e.event === "data") on[e.sessionId ?? e.payload?.sessionId]?.(String(e.payload?.data ?? "")) });
  const open = async () => { const id = ru(); let k = ""; on[id] = (x) => (k += x); await cl.request("createOrAttach", { sessionId: id, cols: 120, rows: 30, cwd: d }); await sleep(900); if (!k) throw new Error("no output routed"); return id };
  const w = (id, data) => cl.notify("write", { sessionId: id, data });
  const until = (id, mark, ms = 60000) => { let tail = ""; return Promise.race([new Promise((r) => (on[id] = (x) => { const y = tail + x; tail = y.slice(-64); if (y.includes(mark)) r(true) })), sleep(ms).then(() => false)]) };
  rec.mem0 = mem(c.pid);
  const A = await open(), B = await open(); w(A, "PS1='$ '; stty -echo\r"); w(B, "cat\r"); await sleep(500);
  const cells = KINDS.flatMap((k) => SIZES.map((s) => [k, s])); if (i % 2) cells.reverse();
  if (MODES.has("bulk") || MODES.has("mem")) for (const [k, s] of cells) { const m = `Z${k}${s}Q`, p = until(A, m), c0 = cpu(c.pid), t = performance.now(); w(A, `cat ${G}/${k}-${s}; printf 'Z%s' '${k}${s}Q'\r`); const ok = await p; rec.cells[k + "-" + s] = [ok ? performance.now() - t : null, cpu(c.pid) - c0]; w(A, "printf '\\033[0m\\033[2J\\033[H'\r"); await sleep(250) }
  const echo = async (n, stop, gap = 15) => { const lat = []; for (let j = 0; j < n && !stop?.(); j++) { const t = performance.now(); const p = new Promise((r) => { on[B] = () => r(performance.now() - t) }); w(B, "x"); lat.push(await Promise.race([p, sleep(5000).then(() => 5000)])); await sleep(gap + (j % 7)) } return lat };
  if (MODES.has("type")) { const idle = await echo(80); rec.typeIdle = [q(idle, 0.5), q(idle, 0.95)];
    let done = false; const fl = until(A, "ZfloodQ").then(() => (done = true)); w(A, `cat ${G}/plain-23m ${G}/colour-23m ${G}/plain-23m ${G}/colour-23m; printf 'Z%s' floodQ\r`); await sleep(200);
    const busy = await echo(400, () => done, 5); await fl; rec.typeFlood = [q(busy, 0.5), q(busy, 0.95), Math.max(...busy), busy.length] }
  if (MODES.has("typeby")) { rec.by = {}; for (const f of ["plain-23m", "colour-23m", "redraw-23m", "unicode-23m"]) { let done = false; const m = `Q${f}Q`, fl = until(A, m).then(() => (done = true)); w(A, `cat ${(G + "/" + f + " ").repeat(4)}; printf 'Q%s' '${f}Q'\r`); await sleep(150); rec.by[f] = (await echo(150, () => done, 3)).map((x) => +x.toFixed(2)); w(A, "\x03"); await sleep(400) } }
  if (MODES.has("cc")) { rec.ctrlc = []; for (let k = 0; k < CC; k++) { let last = 0; on[A] = () => (last = performance.now()); w(A, process.env.CCF ? `cat ${(process.env.CCF.split(",")[k % process.env.CCF.split(",").length] + " ").repeat(6).trim().split(" ").map((f) => G + "/" + f).join(" ")}\r` : `cat ${G}/plain-23m ${G}/colour-23m ${G}/plain-23m ${G}/colour-23m\r`); await sleep(300 + ((k * 37) % 101) + Math.random() * 10); (rec.cpus ??= []).push(+fs.readFileSync(`/proc/${c.pid}/stat`, "utf8").split(") ")[1].split(" ")[36]); const t = performance.now(); w(A, "\x03"); await sleep(150); while (performance.now() - last < 150) await sleep(10); rec.ctrlc.push(+Math.max(0, last - t).toFixed(2)) } }
  if (process.env.MANY) { for (let k = 0; k < +process.env.MANY; k++) { const X = await open(), m = "ZmanyQ"; w(X, "PS1='$ '; stty -echo\r"); await sleep(100); const p = until(X, m); w(X, `cat ${G}/${["colour-1m", "plain-1m", "unicode-1m"][k % 3]}; printf 'Z%s' manyQ\r`); if (!(await p)) throw new Error("many") } }
  rec.mem1 = mem(c.pid);
  if (MODES.has("land")) { rec.land = []; const t9 = performance.now(); while (performance.now() - t9 < 20000) { const l = await echo(1, null, 3); rec.land.push([Math.round(performance.now() - t9), +l[0].toFixed(2)]) } }
  else if (MODES.has("mem")) await sleep(20000);
  rec.mem20 = mem(c.pid);
  if (MODES.has("again")) { rec.first = (await echo(12)).map((x) => +x.toFixed(2)); rec.again = {}; for (const k of ["plain-1m", "colour-1m", "plain-8m", "colour-8m", "redraw-8m"]) { const m = `Y${k}Q`, p = until(A, m), t = performance.now(); w(A, `cat ${G}/${k}; printf 'Y%s' '${k}Q'\r`); await p; rec.again[k] = performance.now() - t; await sleep(200) } }
  fs.appendFileSync(out, JSON.stringify(rec) + "\n"); cl.disconnect(); let h = 0; try { h = JSON.parse(fs.readFileSync(d + "/daemon/pty-host-v2.pid", "utf8")).pid } catch {} c.removeAllListeners("exit"); for (const p of [c.pid, h]) if (p) try { process.kill(p, "SIGKILL") } catch {} await sleep(300);
}
process.exit(0);
