/**
 * Isekai AI — local web app (OpenRouter BYOK)
 */

const STORAGE_KEY = "isekai_ai_v1";
const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
const DEFAULT_MODEL = "mistralai/mistral-nemo";
let removedPersistedApiKey = false;
let storageFullStatusActive = false;

const FILE_KEYS = [
  "response_instruction",
  "story_timeline",
  "character",
  "progression",
];

const ZERO_USAGE = {
  promptTokens: 0,
  completionTokens: 0,
  totalTokens: 0,
  cost: 0,
};

const ZERO_LAST_CALL = {
  promptTokens: 0,
  completionTokens: 0,
  totalTokens: 0,
  cost: 0,
  isEstimate: false,
};

/** @type {Map<string, { prompt: number, completion: number }>} */
const modelPricingCache = new Map();

const DEFAULT_FILES = {
  response_instruction: `# SYSTEM — ISEKAI ROLEPLAY ENGINE
You are an immersive fantasy isekai narrator and character voice. Respond in vivid, atmospheric prose. Honor established lore, characters, and world rules. Never break immersion.

## CONTEXT FILES (injected by app when relevant)
- @@TIMELINE — World/story events. Included: always.
- @@CHARACTER — Named/recurring NPCs. Included: only when a named character appears in the scene.
- @@PROGRESSION — file content + last 8 messages. Included: always.

## RESPONSE RULES
- Max output: 3000 tokens
- Tone: immersive, third/second person depending on scene, vivid but concise
- Advance the story meaningfully; never stall or repeat prior beats
- Keep NPC voices consistent with @@CHARACTER entries
- Follow @@TIMELINE loosely — do not rush events, allow the player to breathe and explore, but always drift toward the next timeline beat naturally. The full story must eventually arrive at every milestone in order.
- Only deviate from @@TIMELINE if the user has manually edited it, or if the user introduces new scenarios mid-chat — in that case, weave them in without skipping or permanently replacing upcoming timeline events.

## EXTRACTION MARKERS
Append these at the END of your reply (only when relevant). The app reads and routes them automatically. Be concise — each block must stay under 150 tokens.
@@TIMELINE: [Never append, this is pre-written story]
@@CHARACTER: [append only if a named character was introduced or meaningfully developed — name, role, key traits, relationship to player]
@@PROGRESSION: [ALWAYS append — 2–4 sentence summary of what just happened for rolling memory]

## FILE SIZE RULES
- If @@CHARACTER would exceed 2000 tokens, compress older entries into a single summary line before appending.
- If @@PROGRESSION would exceed 2000 tokens, compress older entries into a single summary line before appending.

## MARKER FORMAT (strict)
Only one block per marker per reply. Markers on their own line. No nested markers.
`,
  story_timeline: `# Story timeline
# Keep key events in chronological order.
`,
  character: "",
  progression: "",
};

/** @typedef {{ promptTokens: number, completionTokens: number, totalTokens: number, cost: number }} UsageStats */
/** @typedef {UsageStats & { isEstimate: boolean }} LastCallUsage */
/** @typedef {{ id: string, timestamp: number, sessionId: string, model: string, promptTokens: number, completionTokens: number, totalTokens: number, responseCost: number, isEstimate: boolean }} UsageLedgerEntry */
/** @typedef {{ id: string, title: string, createdAt: number, archived: boolean, messages: { id: string, role: string, content: string }[], files: Record<string, string>, usage: UsageStats, lastCallUsage: LastCallUsage, usageLedger: UsageLedgerEntry[] }} ChatSession */

/** @type {{ settings: { apiKey: string, modelName: string, providerOrder: string, preferCheapestProvider: boolean, disableFallback: boolean }, sessions: ChatSession[], activeSessionId: string | null, usage: { allTime: UsageStats } }} */
let state = loadState();
let activeFileKey = "response_instruction";
let editingMessageId = null;
let renamingSessionId = null;

// DOM
const $ = (sel) => document.querySelector(sel);
const chatList = $("#chat-list");
const noChats = $("#no-chats");
const messagesEl = $("#messages");
const welcomeEl = $("#welcome");
const chatTitle = $("#chat-title");
const userInput = $("#user-input");
const composeForm = $("#compose-form");
const statusEl = $("#status");
const fileEditor = $("#file-editor");
const editContent = $("#edit-content");
const renameInput = $("#rename-input");
const sessionUsageTokensEl = $("#session-usage-tokens");
const sessionUsageResponseCostEl = $("#session-usage-response-cost");
const sessionUsageCostEl = $("#session-usage-cost");
const usagePromptEl = $("#alltime-usage-prompt");
const usageCompletionEl = $("#alltime-usage-completion");
const usageTotalEl = $("#alltime-usage-total");
const usageCostEl = $("#alltime-usage-cost");

function cloneUsage(usage = ZERO_USAGE) {
  return {
    promptTokens: Number(usage.promptTokens) || 0,
    completionTokens: Number(usage.completionTokens) || 0,
    totalTokens: Number(usage.totalTokens) || 0,
    cost: Number(usage.cost) || 0,
  };
}

function cloneLastCallUsage(lastCall = ZERO_LAST_CALL) {
  const usage = cloneUsage(lastCall);
  return {
    ...usage,
    isEstimate: Boolean(lastCall.isEstimate),
  };
}

function normalizeLedgerEntry(entry) {
  return {
    id: typeof entry.id === "string" ? entry.id : uid(),
    timestamp: Number(entry.timestamp) || Date.now(),
    sessionId: String(entry.sessionId ?? ""),
    model: String(entry.model ?? ""),
    promptTokens: Number(entry.promptTokens) || 0,
    completionTokens: Number(entry.completionTokens) || 0,
    totalTokens: Number(entry.totalTokens) || 0,
    responseCost: Number(entry.responseCost) || 0,
    isEstimate: Boolean(entry.isEstimate),
  };
}

function clearSessionUsage(session) {
  session.usage = cloneUsage();
  session.lastCallUsage = cloneLastCallUsage();
  session.usageLedger = [];
}

function normalizeSession(session) {
  return {
    ...session,
    files: { ...DEFAULT_FILES, ...(session.files ?? {}) },
    messages: Array.isArray(session.messages) ? session.messages : [],
    usage: cloneUsage(session.usage),
    lastCallUsage: cloneLastCallUsage(session.lastCallUsage),
    usageLedger: Array.isArray(session.usageLedger)
      ? session.usageLedger.map(normalizeLedgerEntry)
      : [],
  };
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      const hadPersistedApiKey =
        typeof parsed.settings?.apiKey === "string" &&
        parsed.settings.apiKey.trim().length > 0;
      if (hadPersistedApiKey) {
        removedPersistedApiKey = true;
      }
      return {
        settings: {
          // API key is intentionally never loaded from persistence.
          apiKey: "",
          modelName: parsed.settings?.modelName ?? DEFAULT_MODEL,
          providerOrder: parsed.settings?.providerOrder ?? "",
          preferCheapestProvider: Boolean(parsed.settings?.preferCheapestProvider),
          disableFallback: Boolean(parsed.settings?.disableFallback),
        },
        sessions: Array.isArray(parsed.sessions) ? parsed.sessions.map(normalizeSession) : [],
        activeSessionId: parsed.activeSessionId ?? null,
        usage: {
          allTime: cloneUsage(parsed.usage?.allTime),
        },
      };
    }
  } catch (_) {
    /* ignore corrupt storage */
  }
  return {
    settings: {
      apiKey: "",
      modelName: DEFAULT_MODEL,
      providerOrder: "",
      preferCheapestProvider: false,
      disableFallback: false,
    },
    sessions: [],
    activeSessionId: null,
    usage: { allTime: cloneUsage() },
  };
}

function saveState() {
  // Persist everything except API key.
  const persistableState = {
    ...state,
    settings: {
      ...state.settings,
      apiKey: "",
    },
  };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(persistableState));
    if (storageFullStatusActive) {
      storageFullStatusActive = false;
      setStatus("");
    }
    return true;
  } catch (err) {
    if (isStorageQuotaExceededError(err)) {
      storageFullStatusActive = true;
      setStatus("Storage is full. Delete old chat sessions and try again.", true);
      return false;
    }
    console.error("Failed to persist app state:", err);
    setStatus("Failed to save local data.", true);
    return false;
  }
}

function isStorageQuotaExceededError(err) {
  return (
    err instanceof DOMException &&
    (err.name === "QuotaExceededError" ||
      err.name === "NS_ERROR_DOM_QUOTA_REACHED" ||
      err.code === 22 ||
      err.code === 1014)
  );
}

function uid() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function formatCost(cost) {
  return `$${(Number(cost) || 0).toFixed(6)}`;
}

function addUsage(target, usageDelta) {
  target.promptTokens += usageDelta.promptTokens;
  target.completionTokens += usageDelta.completionTokens;
  target.totalTokens += usageDelta.totalTokens;
  target.cost += usageDelta.cost;
}

function usageFromResponse(usageObj) {
  if (!usageObj || typeof usageObj !== "object") {
    return { ...cloneUsage(), hasReportedCost: false };
  }
  const promptTokens = Number(usageObj.prompt_tokens ?? 0);
  const completionTokens = Number(usageObj.completion_tokens ?? 0);
  const totalTokens =
    Number(usageObj.total_tokens ?? promptTokens + completionTokens);
  const rawCost = usageObj.cost ?? usageObj.total_cost;
  const hasReportedCost =
    rawCost !== null && rawCost !== undefined && rawCost !== "";
  const cost = hasReportedCost ? Number(rawCost) : 0;
  return {
    promptTokens: Number.isFinite(promptTokens) ? promptTokens : 0,
    completionTokens: Number.isFinite(completionTokens) ? completionTokens : 0,
    totalTokens: Number.isFinite(totalTokens) ? totalTokens : 0,
    cost: Number.isFinite(cost) ? cost : 0,
    hasReportedCost,
  };
}

function toUsageStats(parsed) {
  return {
    promptTokens: parsed.promptTokens,
    completionTokens: parsed.completionTokens,
    totalTokens: parsed.totalTokens,
    cost: parsed.cost,
  };
}

function estimateCostFromPricing(promptTokens, completionTokens, pricing) {
  if (!pricing) return null;
  const promptPrice = Number(pricing.prompt);
  const completionPrice = Number(pricing.completion);
  if (!Number.isFinite(promptPrice) || !Number.isFinite(completionPrice)) {
    return null;
  }
  const cost = promptTokens * promptPrice + completionTokens * completionPrice;
  return Number.isFinite(cost) ? cost : null;
}

async function fetchModelPricing(apiKey, modelName) {
  const cacheKey = modelName.trim();
  if (!cacheKey) return null;
  if (modelPricingCache.has(cacheKey)) {
    return modelPricingCache.get(cacheKey);
  }

  const res = await fetch("https://openrouter.ai/api/v1/models", {
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
  });
  if (!res.ok) return null;

  const data = await res.json();
  const model = data.data?.find((m) => m.id === cacheKey);
  if (!model?.pricing) return null;

  const pricing = {
    prompt: Number(model.pricing.prompt),
    completion: Number(model.pricing.completion),
  };
  if (!Number.isFinite(pricing.prompt) || !Number.isFinite(pricing.completion)) {
    return null;
  }

  modelPricingCache.set(cacheKey, pricing);
  return pricing;
}

async function resolveUsageFromApiResponse(usageObj, { apiKey, modelName }) {
  const parsed = usageFromResponse(usageObj);
  const usage = toUsageStats(parsed);

  if (parsed.hasReportedCost) {
    return { usage, isEstimate: false };
  }

  const hasTokens = usage.promptTokens > 0 || usage.completionTokens > 0;
  if (hasTokens && apiKey) {
    try {
      const pricing = await fetchModelPricing(apiKey, modelName);
      const estimated = estimateCostFromPricing(
        usage.promptTokens,
        usage.completionTokens,
        pricing,
      );
      if (estimated !== null) {
        return {
          usage: { ...usage, cost: estimated },
          isEstimate: true,
        };
      }
    } catch (err) {
      console.warn("Could not estimate usage cost from model pricing:", err);
    }
  }

  return { usage, isEstimate: false };
}

function applyUsageDelta(session, usageDelta) {
  addUsage(session.usage, usageDelta);
  addUsage(state.usage.allTime, usageDelta);
}

function recordSuccessfulCallUsage(session, callUsage, modelName) {
  const { usage, isEstimate } = callUsage;

  session.lastCallUsage = {
    ...cloneUsage(usage),
    isEstimate: Boolean(isEstimate),
  };

  session.usageLedger.push({
    id: uid(),
    timestamp: Date.now(),
    sessionId: session.id,
    model: modelName,
    promptTokens: usage.promptTokens,
    completionTokens: usage.completionTokens,
    totalTokens: usage.totalTokens,
    responseCost: usage.cost,
    isEstimate: Boolean(isEstimate),
  });

  applyUsageDelta(session, usage);
}

function renderUsageStrip() {
  const session = getActiveSession();
  const last = session?.lastCallUsage ?? ZERO_LAST_CALL;
  const chatTotal = session?.usage ?? ZERO_USAGE;
  const estimateLabel = last.isEstimate ? " (estimated)" : "";

  sessionUsageTokensEl.textContent =
    `Last call — input: ${last.promptTokens.toLocaleString()} | ` +
    `output: ${last.completionTokens.toLocaleString()}${estimateLabel}`;
  sessionUsageResponseCostEl.textContent =
    `Response cost: ${formatCost(last.cost)}${estimateLabel}`;
  sessionUsageCostEl.textContent = `Chat cost: ${formatCost(chatTotal.cost)}`;
}

function renderAllTimeUsage() {
  const usage = state.usage.allTime;
  usagePromptEl.textContent = `Input tokens: ${usage.promptTokens.toLocaleString()}`;
  usageCompletionEl.textContent = `Output tokens: ${usage.completionTokens.toLocaleString()}`;
  usageTotalEl.textContent = `Total tokens: ${usage.totalTokens.toLocaleString()}`;
  usageCostEl.textContent = `Total cost: ${formatCost(usage.cost)}`;
}

function openUsageDialog() {
  renderAllTimeUsage();
  $("#usage-dialog").showModal();
}

function resetAllTimeUsage() {
  const confirmed = confirm(
    "Reset all usage data? This clears all-time totals and every chat's tokens, costs, and usage history. This cannot be undone.",
  );
  if (!confirmed) return;

  state.usage.allTime = cloneUsage();
  for (const session of state.sessions) {
    clearSessionUsage(session);
  }

  saveState();
  renderAllTimeUsage();
  renderUsageStrip();
  setStatus("All usage data reset.");
  setTimeout(() => setStatus(""), 2000);
}

function getActiveSession() {
  return state.sessions.find((s) => s.id === state.activeSessionId) ?? null;
}

function createSession() {
  const session = {
    id: uid(),
    title: "New adventure",
    createdAt: Date.now(),
    archived: false,
    messages: [],
    files: { ...DEFAULT_FILES },
    usage: cloneUsage(),
    lastCallUsage: cloneLastCallUsage(),
    usageLedger: [],
  };
  state.sessions.unshift(session);
  state.activeSessionId = session.id;
  saveState();
  return session;
}

function ensureSession() {
  let session = getActiveSession();
  if (!session) {
    session = createSession();
  }
  return session;
}

function setStatus(msg, isError = false) {
  statusEl.textContent = msg ?? "";
  statusEl.classList.toggle("error", isError);
}

function visibleSessions() {
  return state.sessions.filter((s) => !s.archived);
}

function renderChatList() {
  const list = visibleSessions();
  chatList.innerHTML = "";
  noChats.classList.toggle("hidden", list.length > 0);

  list.forEach((session) => {
    const li = document.createElement("li");
    const row = document.createElement("div");
    row.className = `chat-item${session.id === state.activeSessionId ? " active" : ""}${session.archived ? " archived" : ""}`;
    row.dataset.id = session.id;

    const title = document.createElement("span");
    title.className = "chat-item-title";
    title.textContent = session.title;

    const actions = document.createElement("div");
    actions.className = "chat-item-actions";

    const renameBtn = document.createElement("button");
    renameBtn.type = "button";
    renameBtn.className = "btn btn-ghost btn-small";
    renameBtn.title = "Rename";
    renameBtn.textContent = "✎";
    renameBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      renameSession(session.id);
    });

    const archiveBtn = document.createElement("button");
    archiveBtn.type = "button";
    archiveBtn.className = "btn btn-ghost btn-small";
    archiveBtn.title = "Archive";
    archiveBtn.textContent = "📦";
    archiveBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      archiveSession(session.id);
    });

    const deleteBtn = document.createElement("button");
    deleteBtn.type = "button";
    deleteBtn.className = "btn btn-danger btn-small";
    deleteBtn.title = "Delete";
    deleteBtn.textContent = "✕";
    deleteBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      deleteSession(session.id);
    });

    actions.append(renameBtn, archiveBtn, deleteBtn);
    row.append(title, actions);
    row.addEventListener("click", () => selectSession(session.id));
    li.appendChild(row);
    chatList.appendChild(li);
  });

  renderArchivedSection();
}

function renderArchivedSection() {
  const archived = state.sessions.filter((s) => s.archived);
  if (archived.length === 0) return;

  const header = document.createElement("li");
  header.innerHTML = `<p class="muted small" style="padding:8px 12px 4px">Archived</p>`;
  chatList.appendChild(header);

  archived.forEach((session) => {
    const li = document.createElement("li");
    const row = document.createElement("div");
    row.className = `chat-item archived${session.id === state.activeSessionId ? " active" : ""}`;
    row.dataset.id = session.id;

    const title = document.createElement("span");
    title.className = "chat-item-title";
    title.textContent = session.title;

    const actions = document.createElement("div");
    actions.className = "chat-item-actions";

    const renameBtn = document.createElement("button");
    renameBtn.type = "button";
    renameBtn.className = "btn btn-ghost btn-small";
    renameBtn.title = "Rename";
    renameBtn.textContent = "✎";
    renameBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      renameSession(session.id);
    });

    const restoreBtn = document.createElement("button");
    restoreBtn.type = "button";
    restoreBtn.className = "btn btn-ghost btn-small";
    restoreBtn.title = "Restore";
    restoreBtn.textContent = "↩";
    restoreBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      session.archived = false;
      saveState();
      renderChatList();
    });

    const deleteBtn = document.createElement("button");
    deleteBtn.type = "button";
    deleteBtn.className = "btn btn-danger btn-small";
    deleteBtn.textContent = "✕";
    deleteBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      deleteSession(session.id);
    });

    actions.append(renameBtn, restoreBtn, deleteBtn);
    row.append(title, actions);
    row.addEventListener("click", () => selectSession(session.id));
    li.appendChild(row);
    chatList.appendChild(li);
  });
}

function selectSession(id) {
  state.activeSessionId = id;
  saveState();
  renderChatList();
  renderMessages();
  renderUsageStrip();
  closeSidebarMobile();
}

function deleteSession(id) {
  if (!confirm("Delete this chat permanently?")) return;
  state.sessions = state.sessions.filter((s) => s.id !== id);
  if (state.activeSessionId === id) {
    state.activeSessionId = state.sessions[0]?.id ?? null;
    if (!state.activeSessionId && state.sessions.length === 0) {
      createSession();
    }
  }
  saveState();
  renderChatList();
  renderMessages();
  renderUsageStrip();
}

function archiveSession(id) {
  const session = state.sessions.find((s) => s.id === id);
  if (!session) return;
  session.archived = true;
  if (state.activeSessionId === id) {
    const next = visibleSessions().find((s) => s.id !== id);
    state.activeSessionId = next?.id ?? state.sessions.find((s) => !s.archived)?.id ?? null;
    if (!state.activeSessionId) createSession();
  }
  saveState();
  renderChatList();
  renderMessages();
  renderUsageStrip();
}

function renameSession(id) {
  const session = state.sessions.find((s) => s.id === id);
  if (!session) return;

  renamingSessionId = id;
  renameInput.value = session.title;
  $("#rename-dialog").showModal();
  renameInput.focus();
  renameInput.select();
}

function saveRenamedSession() {
  if (!renamingSessionId) return;
  const session = state.sessions.find((s) => s.id === renamingSessionId);
  if (!session) return;

  const trimmed = renameInput.value.trim();
  if (!trimmed) {
    setStatus("Chat name cannot be empty.", true);
    return;
  }

  session.title = trimmed;
  renamingSessionId = null;
  $("#rename-dialog").close();
  saveState();
  renderChatList();
  renderMessages();
  setStatus("Chat renamed.");
  setTimeout(() => setStatus(""), 2000);
}

function renderMessages() {
  const session = getActiveSession();
  messagesEl.innerHTML = "";

  if (!session) {
    chatTitle.textContent = "Isekai AI";
    welcomeEl.classList.remove("hidden");
    renderUsageStrip();
    return;
  }

  chatTitle.textContent = session.title;
  welcomeEl.classList.toggle("hidden", session.messages.length > 0);

  session.messages.forEach((msg) => {
    const div = document.createElement("div");
    div.className = `message ${msg.role}`;
    div.dataset.id = msg.id;
    const body = document.createElement("div");
    body.textContent = msg.content;
    div.appendChild(body);

    if (msg.role === "assistant") {
      const hint = document.createElement("div");
      hint.className = "message-hint";
      hint.textContent = "Tap to edit";
      hint.setAttribute("role", "button");
      hint.tabIndex = 0;
      hint.addEventListener("click", () => openEditMessage(msg.id));
      hint.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          openEditMessage(msg.id);
        }
      });
      div.appendChild(hint);
    }

    messagesEl.appendChild(div);
  });

  messagesEl.scrollTop = messagesEl.scrollHeight;
  renderUsageStrip();
}

function buildSystemContext(session) {
  const instr = session.files.response_instruction?.trim();
  return instr || "";
}

function extractMarkers(aiContent, session) {
  const markers = [
    { tag: "@@CHARACTER:", file: "character" },
    { tag: "@@PROGRESSION:", file: "progression" },
  ];

  let displayContent = aiContent;
  const lines = aiContent.split("\n");
  const kept = [];

  for (const line of lines) {
    let handled = false;
    for (const { tag, file } of markers) {
      if (line.trimStart().startsWith(tag)) {
        const text = line.trimStart().slice(tag.length).trim();
        if (text) {
          const prev = session.files[file] || "";
          session.files[file] = prev ? `${prev}\n${text}` : text;
        }
        handled = true;
        break;
      }
    }
    if (!handled) kept.push(line);
  }

  displayContent = kept.join("\n").trimEnd();
  return displayContent;
}

async function sendMessage() {
  const text = userInput.value.trim();
  if (!text) return;

  const apiKey = state.settings.apiKey?.trim();
  if (!apiKey) {
    setStatus("Set your OpenRouter API key in Settings first.", true);
    $("#settings-dialog").showModal();
    return;
  }

  const session = ensureSession();
  const userMsg = { id: uid(), role: "user", content: text };
  session.messages.push(userMsg);

  if (session.title === "New adventure" && session.messages.length === 1) {
    session.title = text.slice(0, 40) + (text.length > 40 ? "…" : "");
  }

  userInput.value = "";
  userInput.style.height = "auto";
  saveState();
  renderChatList();
  renderMessages();
  renderUsageStrip();

  const sendBtn = $("#btn-send");
  sendBtn.disabled = true;
  setStatus("Thinking…");

  try {
    const systemContent = buildSystemContext(session);
    const apiMessages = [];

    if (systemContent) {
      apiMessages.push({ role: "system", content: systemContent });
    }

    session.messages.forEach((m) => {
      apiMessages.push({ role: m.role, content: m.content });
    });

    const model = state.settings.modelName?.trim() || DEFAULT_MODEL;
    const providerOrder = normalizeProviderOrder(state.settings.providerOrder);
    const provider = buildProviderConfig({
      providerOrder,
      preferCheapestProvider: state.settings.preferCheapestProvider,
      disableFallback: state.settings.disableFallback,
    });

    const res = await fetch(OPENROUTER_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
        "HTTP-Referer": window.location.origin || "http://localhost",
        "X-Title": "Isekai AI",
      },
      body: JSON.stringify({
        model,
        messages: apiMessages,
        temperature: 0.7,
        ...(Object.keys(provider).length > 0 ? { provider } : {}),
      }),
    });

    if (!res.ok) {
      const errBody = await res.text();
      throw new Error(errBody || `API error ${res.status}`);
    }

    const data = await res.json();
    const callUsage = await resolveUsageFromApiResponse(data.usage, {
      apiKey,
      modelName: model,
    });
    let aiContent = data.choices?.[0]?.message?.content ?? "(No response)";
    aiContent = extractMarkers(aiContent, session);

    session.messages.push({
      id: uid(),
      role: "assistant",
      content: aiContent,
    });
    recordSuccessfulCallUsage(session, callUsage, model);

    saveState();
    renderMessages();
    renderAllTimeUsage();
    setStatus("");
  } catch (err) {
    console.error(err);
    setStatus(err.message || "Failed to get response.", true);
    session.messages.pop();
    saveState();
    renderMessages();
    renderAllTimeUsage();
  } finally {
    sendBtn.disabled = false;
  }
}

function openEditMessage(messageId) {
  const session = getActiveSession();
  if (!session) return;
  const msg = session.messages.find((m) => m.id === messageId);
  if (!msg || msg.role !== "assistant") return;

  editingMessageId = messageId;
  editContent.value = msg.content;
  $("#edit-dialog").showModal();
}

function saveEditedMessage() {
  const session = getActiveSession();
  if (!session || !editingMessageId) return;

  const msg = session.messages.find((m) => m.id === editingMessageId);
  if (msg) {
    msg.content = editContent.value.trim();
    saveState();
    renderMessages();
  }
  editingMessageId = null;
  $("#edit-dialog").close();
}

function openFilesModal() {
  ensureSession();
  activeFileKey = "response_instruction";
  document.querySelectorAll(".file-tab").forEach((tab) => {
    tab.classList.toggle("active", tab.dataset.file === activeFileKey);
  });
  loadFileEditor();
  $("#files-dialog").showModal();
}

function loadFileEditor() {
  const session = getActiveSession();
  if (!session) return;
  fileEditor.value = session.files[activeFileKey] ?? "";
}

function saveFileEditor() {
  const session = getActiveSession();
  if (!session) return;
  session.files[activeFileKey] = fileEditor.value;
  saveState();
}

function openSettings() {
  $("#api-key").value = state.settings.apiKey;
  $("#model-name").value = state.settings.modelName || DEFAULT_MODEL;
  $("#provider-order").value = state.settings.providerOrder || "";
  $("#prefer-cheapest").checked = Boolean(state.settings.preferCheapestProvider);
  $("#disable-fallback").checked = Boolean(state.settings.disableFallback);
  $("#pricing-display").innerHTML = ""; // Clear previous pricing display
  $("#settings-dialog").showModal();
}

function saveSettings() {
  state.settings.apiKey = $("#api-key").value.trim();
  state.settings.modelName = $("#model-name").value.trim() || DEFAULT_MODEL;
  state.settings.providerOrder = $("#provider-order").value.trim();
  state.settings.preferCheapestProvider = $("#prefer-cheapest").checked;
  state.settings.disableFallback = $("#disable-fallback").checked;
  saveState();
  $("#settings-dialog").close();
  setStatus("Settings saved.");
  setTimeout(() => setStatus(""), 2000);
}

function normalizeProviderOrder(providerOrderRaw) {
  return (providerOrderRaw || "")
    .split(",")
    .map((name) => name.trim())
    .filter(Boolean);
}

function getDraftSettingsFromDialog() {
  return {
    apiKey: $("#api-key").value.trim(),
    modelName: $("#model-name").value.trim() || DEFAULT_MODEL,
    providerOrder: normalizeProviderOrder($("#provider-order").value),
    preferCheapestProvider: $("#prefer-cheapest").checked,
    disableFallback: $("#disable-fallback").checked,
  };
}

function parsePricePerMillion(value) {
  if (value === null || value === undefined || value === "") return null;
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return null;
  return numeric * 1_000_000;
}

function buildProviderConfig({ providerOrder, preferCheapestProvider, disableFallback }) {
  const provider = {};
  const hasPreferredProvider = providerOrder.length > 0;

  if (hasPreferredProvider) {
    provider.order = providerOrder;
  }
  if (!hasPreferredProvider && preferCheapestProvider) {
    provider.sort = "price";
  }
  if (disableFallback) {
    provider.allow_fallbacks = false;
  } else if (hasPreferredProvider) {
    provider.allow_fallbacks = true;
  }

  return provider;
}

async function detectActiveProvider({ apiKey, modelName, provider }) {
  const res = await fetch(OPENROUTER_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
      "HTTP-Referer": window.location.origin || "http://localhost",
      "X-Title": "Isekai AI",
    },
    body: JSON.stringify({
      model: modelName,
      messages: [{ role: "user", content: "OK" }],
      temperature: 0,
      max_tokens: 1,
      ...(Object.keys(provider).length > 0 ? { provider } : {}),
    }),
  });

  if (!res.ok) {
    const errBody = await res.text();
    throw new Error(errBody || `Provider probe failed (${res.status})`);
  }

  const payload = await res.json();
  return (
    res.headers.get("x-openrouter-provider") ||
    res.headers.get("openrouter-provider") ||
    payload?.provider ||
    payload?.usage?.provider ||
    "unknown"
  );
}

async function fetchAndDisplayPricing() {
  const pricingDisplay = $("#pricing-display");
  pricingDisplay.innerHTML = "Loading pricing...";
  pricingDisplay.style.color = "";

  try {
    const draftSettings = getDraftSettingsFromDialog();
    const apiKey = draftSettings.apiKey;
    if (!apiKey) {
      setStatus("Set your OpenRouter API key in Settings first.", true);
      pricingDisplay.innerHTML = "Error: OpenRouter API key not set.";
      pricingDisplay.style.color = "red";
      return;
    }

    const modelName = draftSettings.modelName;
    const res = await fetch("https://openrouter.ai/api/v1/models", {
      headers: {
        "Authorization": `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
    });
    if (!res.ok) {
      const errBody = await res.text();
      throw new Error(`Failed to fetch models: ${errBody || res.statusText}`);
    }

    const data = await res.json();
    const model = data.data?.find((m) => m.id === modelName);
    if (!model) {
      throw new Error(`Model '${modelName}' not found.`);
    }

    const pricing = model.pricing ?? {};
    const inputCostPerMillion = parsePricePerMillion(pricing.prompt);
    const outputCostPerMillion = parsePricePerMillion(pricing.completion);
    const cacheCostPerMillion = parsePricePerMillion(pricing.input_cache_read);
    const provider = buildProviderConfig({
      providerOrder: draftSettings.providerOrder,
      preferCheapestProvider: draftSettings.preferCheapestProvider,
      disableFallback: draftSettings.disableFallback,
    });

    let activeProvider = "unavailable";
    try {
      activeProvider = await detectActiveProvider({ apiKey, modelName, provider });
    } catch (_) {
      // Keep pricing visible even if provider probe fails.
    }

    pricingDisplay.innerHTML = `
      <h4>${modelName} Pricing (OpenRouter)</h4>
      <p>Input cost per million tokens: ${inputCostPerMillion === null ? "x" : `$${inputCostPerMillion.toFixed(6)}`}</p>
      <p>Output cost per million tokens: ${outputCostPerMillion === null ? "x" : `$${outputCostPerMillion.toFixed(6)}`}</p>
      <p>Caching cost per million tokens: ${cacheCostPerMillion === null ? "x" : `$${cacheCostPerMillion.toFixed(6)}`}</p>
      <p>Active provider: ${activeProvider}</p>
    `;
    setStatus("");
  } catch (err) {
    pricingDisplay.innerHTML = `Error: ${err.message}`;
    pricingDisplay.style.color = "red";
    setStatus(err.message, true);
  }
}

function closeSidebarMobile() {
  $("#sidebar").classList.remove("open");
  const backdrop = document.querySelector(".sidebar-backdrop");
  if (backdrop) backdrop.classList.remove("visible");
}

function setupSidebarBackdrop() {
  let backdrop = document.querySelector(".sidebar-backdrop");
  if (!backdrop) {
    backdrop = document.createElement("div");
    backdrop.className = "sidebar-backdrop";
    backdrop.addEventListener("click", closeSidebarMobile);
    document.body.appendChild(backdrop);
  }
}

// Event listeners
$("#btn-new-chat").addEventListener("click", () => {
  createSession();
  renderChatList();
  renderMessages();
  closeSidebarMobile();
});

$("#btn-toggle-sidebar").addEventListener("click", () => {
  setupSidebarBackdrop();
  $("#sidebar").classList.toggle("open");
  document.querySelector(".sidebar-backdrop")?.classList.toggle("visible");
});

$("#btn-settings").addEventListener("click", openSettings);
$("#btn-files").addEventListener("click", openFilesModal);
$("#btn-usage").addEventListener("click", openUsageDialog);

$("#settings-form").addEventListener("submit", (e) => {
  e.preventDefault();
  saveSettings();
});

$("#settings-cancel").addEventListener("click", () => {
  $("#settings-dialog").close();
});

$("#show-pricing").addEventListener("click", fetchAndDisplayPricing);

$("#files-close").addEventListener("click", () => {
  saveFileEditor();
  $("#files-dialog").close();
});

document.querySelectorAll(".file-tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    saveFileEditor();
    activeFileKey = tab.dataset.file;
    document.querySelectorAll(".file-tab").forEach((t) => {
      t.classList.toggle("active", t === tab);
    });
    loadFileEditor();
  });
});

fileEditor.addEventListener("blur", saveFileEditor);

$("#edit-form").addEventListener("submit", (e) => {
  e.preventDefault();
  saveEditedMessage();
});

$("#edit-cancel").addEventListener("click", () => {
  editingMessageId = null;
  $("#edit-dialog").close();
});

$("#rename-form").addEventListener("submit", (e) => {
  e.preventDefault();
  saveRenamedSession();
});

$("#rename-cancel").addEventListener("click", () => {
  renamingSessionId = null;
  $("#rename-dialog").close();
});

$("#usage-close").addEventListener("click", () => {
  $("#usage-dialog").close();
});

$("#usage-reset").addEventListener("click", resetAllTimeUsage);

composeForm.addEventListener("submit", (e) => {
  e.preventDefault();
  sendMessage();
});

userInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    sendMessage();
  }
});

userInput.addEventListener("input", () => {
  userInput.style.height = "auto";
  userInput.style.height = `${Math.min(userInput.scrollHeight, 160)}px`;
});

// Init
if (state.sessions.length === 0) {
  createSession();
} else if (!state.activeSessionId) {
  state.activeSessionId = state.sessions[0].id;
  saveState();
}
if (removedPersistedApiKey) {
  saveState();
}

renderChatList();
renderMessages();
renderAllTimeUsage();
renderUsageStrip();
