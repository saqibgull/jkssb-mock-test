const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const PORT = 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "";
const PUBLIC_DIR = path.join(__dirname, "public");
const DATA_DIR = path.join(__dirname, "data");
const QUESTIONS_FILE = path.join(DATA_DIR, "questions.json");
const ATTEMPTS_FILE = path.join(DATA_DIR, "attempts.json");

// Active admin login sessions stored only in server memory
const activeSessions = new Set();

function hashText(text) {
  return crypto.createHash("sha256").update(String(text)).digest();
}

function isValidPassword(input) {
  if (!ADMIN_PASSWORD) return false;
  const expected = hashText(ADMIN_PASSWORD);
  const actual = hashText(input || "");
  return crypto.timingSafeEqual(expected, actual);
}

function parseCookies(cookieHeader) {
  const cookies = {};
  if (!cookieHeader) return cookies;
  for (const part of cookieHeader.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key) cookies[key] = decodeURIComponent(rest.join("="));
  }
  return cookies;
}

function isAdminAuthenticated(req) {
  const cookies = parseCookies(req.headers.cookie);
  const token = cookies.admin_session;
  return Boolean(token && activeSessions.has(token));
}

// Make sure the data folder and questions file exist
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}
if (!fs.existsSync(QUESTIONS_FILE)) {
  fs.writeFileSync(QUESTIONS_FILE, "[]", "utf8");
}
if (!fs.existsSync(ATTEMPTS_FILE)) {
  fs.writeFileSync(ATTEMPTS_FILE, "[]", "utf8");
}

function readAttempts() {
  try {
    const parsed = JSON.parse(fs.readFileSync(ATTEMPTS_FILE, "utf8"));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveAttempts(attempts) {
  fs.writeFileSync(ATTEMPTS_FILE, JSON.stringify(attempts, null, 2), "utf8");
}

// Helper: read all questions from our simple JSON "database"
function readQuestions() {
  try {
    const raw = fs.readFileSync(QUESTIONS_FILE, "utf8");
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    // Ensure every question has a subject and topic
    return parsed.map((q) => ({
      ...q,
      subject: String(q.subject || "General").trim() || "General",
      topic: String(q.topic || "General").trim() || "General",
    }));
  } catch {
    return [];
  }
}

// Helper: save all questions back to the JSON file
function saveQuestions(questions) {
  fs.writeFileSync(QUESTIONS_FILE, JSON.stringify(questions, null, 2), "utf8");
}

// Helper: send a JSON response to the browser
function sendJson(res, statusCode, data) {
  res.writeHead(statusCode, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(data));
}

// Helper: read the JSON body sent by the frontend
function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk.toString();
      if (body.length > 5 * 1024 * 1024) {
        reject(new Error("Request body too large (max 5MB)"));
        req.destroy();
      }
    });
    req.on("end", () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch {
        reject(new Error("Invalid JSON body"));
      }
    });
    req.on("error", reject);
  });
}

// Helper: parse a single CSV line (handles quotes like "Hello, world")
function parseCsvLine(line) {
  const fields = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      fields.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  fields.push(current.trim());
  return fields;
}

// Helper: validate a question object before saving it
function normalizeQuestion(item) {
  const subject = String(item.subject || "General").trim() || "General";
  const topic = String(item.topic || "General").trim() || "General";
  const question = String(item.question || "").trim();
  const options = Array.isArray(item.options)
    ? item.options.map((o) => String(o || "").trim()).filter(Boolean)
    : [];
  const answerIndex = Number(item.answerIndex);
  const explanation = String(item.explanation || "").trim();

  if (!question) return { error: "Question text is required." };
  if (options.length < 2) return { error: "At least 2 options are required." };
  if (!Number.isInteger(answerIndex) || answerIndex < 0 || answerIndex >= options.length) {
    return { error: "Correct answer index is out of range." };
  }

  return {
    data: {
      id: "q-" + crypto.randomUUID().slice(0, 8),
      subject,
      topic,
      question,
      options,
      answerIndex,
      explanation,
    },
  };
}

// Helper: serve static files from the /public folder
function serveStaticFile(res, filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const mimeTypes = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
  };

  fs.readFile(filePath, (err, content) => {
    if (err) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not found");
      return;
    }
    res.writeHead(200, { "Content-Type": mimeTypes[ext] || "application/octet-stream" });
    res.end(content);
  });
}

// Main server: decides what to do for every incoming URL request
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const pathname = url.pathname;
  const method = req.method;

  try {
    // 1. STUDENT API: List all available tests/subjects and their topics with counts
    if (method === "GET" && pathname === "/api/tests") {
      const subjectMap = new Map();
      for (const q of readQuestions()) {
        if (!subjectMap.has(q.subject)) {
          subjectMap.set(q.subject, { name: q.subject, count: 0, topicsMap: new Map() });
        }
        const entry = subjectMap.get(q.subject);
        entry.count++;
        entry.topicsMap.set(q.topic, (entry.topicsMap.get(q.topic) || 0) + 1);
      }
      const tests = Array.from(subjectMap.values()).map((entry) => ({
        name: entry.name,
        count: entry.count,
        topics: Array.from(entry.topicsMap.entries()).map(([name, count]) => ({ name, count })),
      }));
      return sendJson(res, 200, { tests });
    }

    // 2. STUDENT API: Get questions for a test/topic WITHOUT correct answers (no cheating!)
    if (method === "GET" && pathname === "/api/questions") {
      const subject = (url.searchParams.get("subject") || "").trim();
      const topic = (url.searchParams.get("topic") || "").trim();
      let questions = readQuestions();
      if (subject && subject !== "__ALL__") {
        questions = questions.filter((q) => q.subject === subject);
      }
      if (topic && topic !== "__ALL__") {
        questions = questions.filter((q) => q.topic === topic);
      }
      const safeQuestions = questions.map((q) => ({
        id: q.id,
        subject: q.subject,
        topic: q.topic,
        source: q.source || "",
        question: q.question,
        options: q.options,
      }));
      return sendJson(res, 200, {
        subject: subject || "__ALL__",
        topic: topic || "__ALL__",
        questions: safeQuestions,
      });
    }

    // 3. STUDENT API: Submit answers and get graded by the backend
    if (method === "POST" && pathname === "/api/submit") {
      const body = await readBody(req);
      const userAnswers = body.answers || {};
      const subject = String(body.subject || "").trim();
      const topic = String(body.topic || "").trim();
      const studentName = String(body.studentName || "").trim().slice(0, 50) || "Anonymous";
      const negativeMarking = body.negativeMarking !== false; // default ON (JKSSB -0.25)
      const penalty = negativeMarking ? 0.25 : 0;

      let questions = readQuestions();
      if (subject && subject !== "__ALL__") {
        questions = questions.filter((q) => q.subject === subject);
      }
      if (topic && topic !== "__ALL__") {
        questions = questions.filter((q) => q.topic === topic);
      }

      let correct = 0;
      let wrong = 0;
      let unanswered = 0;

      const results = questions.map((q) => {
        const selected = userAnswers[q.id];
        const hasSelection = selected !== undefined && selected !== null && selected !== "";
        const selectedIndex = hasSelection ? Number(selected) : -1;
        const isUnanswered = selectedIndex < 0;
        const isCorrect = !isUnanswered && selectedIndex === q.answerIndex;

        if (isUnanswered) unanswered++;
        else if (isCorrect) correct++;
        else wrong++;

        return {
          id: q.id,
          subject: q.subject,
          topic: q.topic,
          source: q.source || "",
          question: q.question,
          options: q.options,
          selectedIndex,
          answerIndex: q.answerIndex,
          isUnanswered,
          isCorrect,
          explanation: q.explanation || "",
        };
      });

      const total = questions.length;
      const marks = Math.round((correct - wrong * penalty) * 100) / 100;
      const percentage = total ? Math.round((marks / total) * 1000) / 10 : 0;

      // Save attempt to score history / leaderboard
      const attempt = {
        id: "a-" + crypto.randomUUID().slice(0, 8),
        studentName,
        subject: subject || "__ALL__",
        topic: topic || "__ALL__",
        correct,
        wrong,
        unanswered,
        total,
        marks,
        penalty,
        negativeMarking,
        percentage,
        createdAt: new Date().toISOString(),
      };
      const attempts = readAttempts();
      attempts.push(attempt);
      saveAttempts(attempts);

      return sendJson(res, 200, {
        ...attempt,
        score: correct,
        results,
      });
    }

    // 3b. STUDENT API: Leaderboard & recent score history
    if (method === "GET" && pathname === "/api/leaderboard") {
      const attempts = readAttempts();
      const leaderboard = [...attempts]
        .sort((a, b) => b.percentage - a.percentage || b.marks - a.marks || b.createdAt.localeCompare(a.createdAt))
        .slice(0, 10);
      const recent = [...attempts]
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, 10);
      return sendJson(res, 200, { totalAttempts: attempts.length, leaderboard, recent });
    }

    // 4. ADMIN AUTH: Login, Logout, and Session Check
    if (method === "POST" && pathname === "/api/admin/login") {
      if (!ADMIN_PASSWORD) {
        return sendJson(res, 503, { error: "Admin login is disabled. Set the ADMIN_PASSWORD environment variable and restart the server." });
      }
      const body = await readBody(req);
      if (!isValidPassword(body.password)) {
        return sendJson(res, 401, { error: "Incorrect password." });
      }
      const token = crypto.randomBytes(24).toString("hex");
      activeSessions.add(token);
      res.writeHead(200, {
        "Content-Type": "application/json; charset=utf-8",
        "Set-Cookie": `admin_session=${token}; HttpOnly; Path=/; SameSite=Lax`,
      });
      res.end(JSON.stringify({ authenticated: true }));
      return;
    }

    if (method === "POST" && pathname === "/api/admin/logout") {
      const cookies = parseCookies(req.headers.cookie);
      if (cookies.admin_session) activeSessions.delete(cookies.admin_session);
      res.writeHead(200, {
        "Content-Type": "application/json; charset=utf-8",
        "Set-Cookie": "admin_session=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax",
      });
      res.end(JSON.stringify({ authenticated: false }));
      return;
    }

    if (method === "GET" && pathname === "/api/admin/me") {
      return sendJson(res, 200, { authenticated: isAdminAuthenticated(req) });
    }

    // Gate EVERY other /api/admin/* route behind login
    if (pathname.startsWith("/api/admin/") && !isAdminAuthenticated(req)) {
      return sendJson(res, 401, { error: "Admin login required." });
    }

    // 5. ADMIN API: Get all questions WITH answers (for managing them)
    if (method === "GET" && pathname === "/api/admin/questions") {
      return sendJson(res, 200, { questions: readQuestions() });
    }

    // 5. ADMIN API: Add a single question
    if (method === "POST" && pathname === "/api/admin/questions") {
      const body = await readBody(req);
      const normalized = normalizeQuestion(body);
      if (normalized.error) {
        return sendJson(res, 400, { error: normalized.error });
      }
      const questions = readQuestions();
      questions.push(normalized.data);
      saveQuestions(questions);
      return sendJson(res, 201, { question: normalized.data });
    }

    // 6. ADMIN API: Bulk upload questions from CSV text
    // Format: question,optionA,optionB,optionC,optionD,answer,explanation
    // "answer" can be A/B/C/D or 1/2/3/4 or 0/1/2/3
    if (method === "POST" && pathname === "/api/admin/upload-csv") {
      const body = await readBody(req);
      const csvText = String(body.csv || "").trim();
      const subject = String(body.subject || "General").trim() || "General";
      const replaceExisting = Boolean(body.replace === true);

      if (!csvText) {
        return sendJson(res, 400, { error: "CSV content is empty." });
      }

      const lines = csvText.split(/\r?\n/).filter((l) => l.trim().length > 0);
      if (lines.length === 0) {
        return sendJson(res, 400, { error: "No rows found in CSV." });
      }

      // Skip header row if the first column says "question"
      const firstRow = parseCsvLine(lines[0]);
      const startIndex = firstRow[0].toLowerCase() === "question" ? 1 : 0;

      const added = [];
      const errors = [];

      for (let i = startIndex; i < lines.length; i++) {
        const cols = parseCsvLine(lines[i]);
        const rowNum = i + 1;

        if (cols.length < 6) {
          errors.push(`Row ${rowNum}: expected at least 6 columns (question, A, B, C, D, answer).`);
          continue;
        }

        const [question, optA, optB, optC, optD, rawAnswer, explanation = ""] = cols;
        const options = [optA, optB, optC, optD].filter((o) => o !== "");

        let answerIndex = -1;
        const ans = rawAnswer.trim().toUpperCase();
        if (["A", "B", "C", "D"].includes(ans)) {
          answerIndex = ans.charCodeAt(0) - 65; // A=0, B=1, C=2, D=3
        } else if (["1", "2", "3", "4"].includes(ans)) {
          answerIndex = Number(ans) - 1;
        } else if (ans === "0") {
          answerIndex = 0;
        }

        const normalized = normalizeQuestion({ subject, question, options, answerIndex, explanation });
        if (normalized.error) {
          errors.push(`Row ${rowNum}: ${normalized.error}`);
        } else {
          added.push(normalized.data);
        }
      }

      if (added.length === 0) {
        return sendJson(res, 400, {
          error: "No valid questions found in CSV.",
          errors,
        });
      }

      const nextQuestions = replaceExisting ? added : [...readQuestions(), ...added];
      saveQuestions(nextQuestions);
      return sendJson(res, 200, {
        subject,
        addedCount: added.length,
        totalCount: nextQuestions.length,
        errors,
      });
    }

    // 7. ADMIN API: Delete a single question by ID
    if (method === "DELETE" && pathname.startsWith("/api/admin/questions/")) {
      const id = decodeURIComponent(pathname.replace("/api/admin/questions/", ""));
      const questions = readQuestions();
      const filtered = questions.filter((q) => q.id !== id);
      if (filtered.length === questions.length) {
        return sendJson(res, 404, { error: "Question not found." });
      }
      saveQuestions(filtered);
      return sendJson(res, 200, { deletedId: id, totalCount: filtered.length });
    }

    // 8. ADMIN API: Delete an entire subject/test
    if (method === "DELETE" && pathname.startsWith("/api/admin/tests/")) {
      const subject = decodeURIComponent(pathname.replace("/api/admin/tests/", ""));
      const questions = readQuestions();
      const filtered = questions.filter((q) => q.subject !== subject);
      saveQuestions(filtered);
      return sendJson(res, 200, {
        deletedSubject: subject,
        removedCount: questions.length - filtered.length,
        totalCount: filtered.length,
      });
    }

    // 7. PAGES: Serve HTML/CSS/JS files
    if (method === "GET" && pathname === "/") {
      return serveStaticFile(res, path.join(PUBLIC_DIR, "index.html"));
    }
    if (method === "GET" && pathname === "/admin") {
      return serveStaticFile(res, path.join(PUBLIC_DIR, "admin.html"));
    }
    if (method === "GET") {
      const safePath = path.normalize(pathname).replace(/^(\.\.(\/|\\|$))+/, "");
      const fullPath = path.join(PUBLIC_DIR, safePath);
      if (fullPath.startsWith(PUBLIC_DIR) && fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
        return serveStaticFile(res, fullPath);
      }
    }

    sendJson(res, 404, { error: "Route not found" });
  } catch (err) {
    sendJson(res, 400, { error: err.message || "Something went wrong" });
  }
});

server.listen(PORT, () => {
  console.log(`Mock Test App running at:`);
  console.log(`  Student view: http://localhost:${PORT}`);
  console.log(`  Admin view:   http://localhost:${PORT}/admin`);
  if (!ADMIN_PASSWORD) {
    console.log(`  Admin login DISABLED: set ADMIN_PASSWORD env var to enable /admin.`);
  }
});
