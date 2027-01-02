"use strict";

const DEFAULT_API = "https://fastapi-and-postgresql-uecm.onrender.com";
// Short name for looking up a control by its HTML id.
function $(id) {
  return document.getElementById(id);
}

// Browser preferences can survive a reload. If storage is blocked, the page still works.
const storage = {
  get(key) {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch {
      /* private mode */
    }
  },
};

// Theme changes are local UI updates. They never fetch or modify student records.
const themeToggle = $("themeToggle");
function applyTheme(dark) {
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  themeToggle.setAttribute("aria-pressed", String(dark));
  themeToggle.title = dark ? "Switch to light mode" : "Switch to dark mode";
}

applyTheme(storage.get("rankrushTheme") === "dark");
themeToggle.addEventListener("click", () => {
  const dark = document.documentElement.dataset.theme !== "dark";
  applyTheme(dark);
  storage.set("rankrushTheme", document.documentElement.dataset.theme);
});

// Data flow: refresh() loads everyone, renderArena() ranks the course,
// then renderList() displays the current search results and page.
const state = {
  api: storage.get("serverUrl") || DEFAULT_API,
  course: "",
  page: 1,
  limit: 10,
  everyone: [],
  editing: null, // student being edited, or null when adding
  selected: null, // student open in the view or delete dialog
  highlight: null, // id of the row to flash after saving
};

/* ---------- API ---------- */

class ApiError extends Error {
  constructor(message, status, fields = {}) {
    super(message);
    this.status = status;
    this.fields = fields;
  }
}

// Stop waiting immediately if the original request times out.
function waitForRetry(delay, signal) {
  return new Promise((resolve) => {
    const timer = setTimeout(finish, delay);
    signal.addEventListener("abort", finish, { once: true });
    function finish() {
      clearTimeout(timer);
      signal.removeEventListener("abort", finish);
      resolve();
    }
  });
}

// A sleeping Render instance can return a gateway page before FastAPI starts.
// Only retry reads. A write might have succeeded even if its response was lost.
async function fetchFromApi(api, path, options) {
  const url = api + path;
  if (options.method !== "GET" || api !== DEFAULT_API) return fetch(url, options);

  // All attempts share the original timeout. A missing CORS header on a 502
  // makes the browser report a network error instead of an HTTP status.
  for (const delay of [3000, 6000, 9000, 12000, 15000, 15000]) {
    try {
      const response = await fetch(url, options);
      const loadingPage =
        response.ok && response.headers.get("content-type")?.includes("text/html");
      if (!loadingPage && ![502, 503, 504].includes(response.status)) return response;
    } catch (error) {
      if (options.signal.aborted || navigator.onLine === false) throw error;
    }
    await waitForRetry(delay, options.signal);
    options.signal.throwIfAborted();
    if (api !== state.api) throw new Error("Server changed");
  }
  return fetch(url, options);
}

async function request(path, method = "GET", body = null) {
  // Both modes share the same UI. Demo writes stay in memory.
  if (demo) return sampleRequest(path, method, body);

  const api = state.api;
  const options = {
    method,
    cache: "no-store",
    signal: AbortSignal.timeout(70000), // Allow time for a sleeping host to wake.
  };
  if (body) {
    options.headers = { "Content-Type": "application/json" };
    options.body = JSON.stringify(body);
  }

  let response;
  try {
    response = await fetchFromApi(api, path, options);
  } catch {
    if (api === state.api) setStatus(false);
    throw new ApiError(
      `Can't reach ${api}. Check that the server is running.`,
      0,
    );
  }

  // fetch resolves even for HTTP errors. A gateway error can also return HTML.
  const data = await response.json().catch(() => null);
  if (api === state.api) setStatus(response.status < 500 && data !== null);
  if (response.ok && data === null) {
    throw new ApiError("The server is still starting. Please try again.", 503);
  }
  if (response.ok) return data;

  const detail = data?.detail;
  if (Array.isArray(detail)) {
    // FastAPI validation errors (422)
    const fields = {};
    for (const item of detail)
      fields[item.loc.at(-1)] = item.msg.replace(/^Value error, /, "");
    throw new ApiError(
      Object.values(fields).join(". "),
      response.status,
      fields,
    );
  }
  throw new ApiError(
    detail || `The server returned an error (${response.status}).`,
    response.status,
  );
}

// Encode the ID so characters like ? or # cannot change the URL structure.
function studentPath(prefix, id) {
  return prefix + "/" + encodeURIComponent(id);
}

/* ---------- Helpers ---------- */

// Same thresholds as StudentResponse.grade in main.py
function gradeFor(marks) {
  if (marks >= 90) return "A+";
  if (marks >= 80) return "A";
  if (marks >= 70) return "B";
  if (marks >= 60) return "C";
  return "F";
}

// Pass user-entered values as textContent so the browser treats them as plain text.
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function gradeBadge(marks, node = el("span")) {
  const grade = gradeFor(marks);
  node.dataset.grade = grade;
  node.className = "grade";
  if (marks >= 80) node.classList.add("top");
  if (grade === "F") node.classList.add("fail");
  node.textContent = grade;
  return node;
}

function setStatus(online) {
  $("statusBtn").dataset.state = online ? "online" : "offline";
  $("statusText").textContent = online ? "Connected" : "Server offline";
}

function toast(message, type = "success") {
  const box = $("toasts");
  const note = el("div", { className: `toast ${type}`, textContent: message });
  box.append(note);
  // Re-open the popover so it stacks above any open dialog
  if (box.showPopover) {
    box.popover = "manual";
    if (box.matches(":popover-open")) box.hidePopover();
    box.showPopover();
  }
  setTimeout(() => {
    note.remove();
    if (!box.children.length && box.matches("[popover]:popover-open"))
      box.hidePopover();
  }, 4000);
}

/* ---------- Loading ---------- */

/* Local showcase data never reaches the API. */
const demo = new URLSearchParams(location.search).has("demo");
const sampleNames = [
  "Priya Sharma",
  "Rahul Verma",
  "Ananya Gupta",
  "Rohan Singh",
  "Neha Patel",
  "Aditya Joshi",
  "Pooja Mishra",
  "Aarav Mehta",
  "Sneha Iyer",
  "Karan Malhotra",
  "Vivek Rao",
  "Kavya Nair",
];
const sampleCourses = ["Game Design", "Computer Science", "Visual Arts"];
const sampleMarks = [98, 95, 92, 89, 87, 84, 78, 75, 71, 65, 61, 58];
const samples = [];

// Cycle through the courses so each one has students to compare.
for (let i = 0; i < sampleNames.length; i++) {
  samples.push({
    name: sampleNames[i],
    id: "P" + (101 + i),
    age: 18 + (i % 5),
    email: "student" + i + "@example.com",
    course: sampleCourses[i % sampleCourses.length],
    marks: sampleMarks[i],
  });
}

function sampleRequest(path, method, body) {
  if (path.startsWith("/students?"))
    return { students: [...samples], total_students: samples.length };
  if (method === "POST") {
    if (samples.some((s) => s.id === body.id))
      throw new ApiError("ID already exists.", 409);
    samples.push(body);
    return body;
  }
  const id = decodeURIComponent(path.split("/").pop());
  const index = samples.findIndex((student) => student.id === id);
  if (index < 0) throw new ApiError("Student not found.", 404);
  if (method === "DELETE") return samples.splice(index, 1)[0];
  if (method === "PUT") Object.assign(samples[index], body);
  return samples[index];
}

/* Original pixel mascots, built from a fixed set of shapes and colors. */
function avatar(id, crown = false) {
  // The same ID always produces the same avatar. Wrap at 2^32 to keep
  // the original 32-bit values even for long IDs.
  let seed = 0;
  for (const character of id) {
    seed = (31 * seed + character.codePointAt(0)) % (2 ** 32);
  }
  const colors = [
    "#ff91c9",
    "#ffb534",
    "#84f9bc",
    "#bdabff",
    "#ff785e",
    "#81dcff",
  ];
  const earShapes = [
    "M4 13V4H8V6H10V8H14V10H18V8H22V6H24V4H28V13",
    "M5 14V7H8V5H12V8H14V11H18V8H20V5H24V7H27V14",
    "M6 14V11H10V8H14V5H18V8H22V11H26V14",
  ];
  const color = colors[seed % colors.length];
  const ears = earShapes[seed % earShapes.length];
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 32 32");
  svg.setAttribute("aria-hidden", "true");
  svg.classList.add("avatar");
  svg.innerHTML = `
    <path stroke="black" stroke-width="2" fill="${color}" d="${ears}V14H30V23H28V26H26V30H19V28H13V30H6V26H4V23H2V14H4V13Z"/>
    <path fill="white" d="M11 27V24H13V22H19V24H21V27Z M6 12H10V14H6Z"/>
    <path fill="#ff546c" d="M5 19H10V21H5ZM22 19H27V21H22Z"/>
    <path d="M9 14H12V19H9ZM20 14H23V19H20ZM13 19H15V21H17V19H19V22H13Z"/>
    <path fill="white" d="M9 14H10V16H9ZM20 14H21V16H20Z"/>
    ${seed % 4 === 0 ? '<path d="M5 14H27V16H25V20H18V16H14V20H7V16H5Z"/><path fill="white" d="M8 15H11V16H8ZM19 15H22V16H19Z"/>' : ""}
    ${crown ? '<path stroke="black" stroke-width="2" fill="#ffeb3b" d="M8 9L6 0L12 3L16 -2L20 3L26 0L24 9Z"/><path fill="#ff5252" d="M14 4H18V7H14Z"/>' : ""}`;
  return svg;
}

/* ---------- Load the class and build the leaderboard ---------- */

let latestRequest = 0;
let ranked = [];
let loadError;

async function refresh() {
  // A slow response from an earlier refresh must not overwrite a newer one.
  latestRequest++;
  const requestNumber = latestRequest;
  $("summary").textContent = "Loading scores…";
  try {
    const everyone = [];
    let page = 1;
    // API pages hold up to 100 students. Rankings need the entire class.
    while (true) {
      const data = await request(`/students?limit=100&page=${page}`);
      if (requestNumber !== latestRequest) return;
      everyone.push(...data.students);
      if (everyone.length >= data.total_students || data.students.length === 0) break;
      page++;
    }
    state.everyone = everyone;
    loadError = null;
  } catch (error) {
    if (requestNumber !== latestRequest) return;
    state.everyone = [];
    loadError = error;
  }
  updateCourses();
  renderArena();
}

function updateCourses() {
  // Group "Python" and "python" under one key, keeping the last spelling.
  const courseNames = new Map();
  for (const student of state.everyone) {
    courseNames.set(student.course.toLowerCase(), student.course);
  }

  const courses = Array.from(courseNames.values()).sort();
  $("course").replaceChildren(new Option("All courses", ""));
  $("courseList").replaceChildren();
  for (const course of courses) {
    $("course").append(new Option(course, course));
    $("courseList").append(new Option(course));
  }

  // The last student in the selected course may have been deleted.
  if (!courses.includes(state.course)) state.course = "";
  $("course").value = state.course;
}

function rankStudents() {
  const course = state.course.toLowerCase();
  const students = [];
  for (const student of state.everyone) {
    if (!course || student.course.toLowerCase() === course) {
      students.push(student);
    }
  }

  // Highest marks first. Break ties alphabetically for a stable podium.
  students.sort((a, b) => {
    if (a.marks === b.marks) return a.name.localeCompare(b.name);
    return b.marks - a.marks;
  });

  // Competition ranking: marks 95, 95, 90 receive ranks 1, 1, 3.
  let rank = 0;
  for (let i = 0; i < students.length; i++) {
    if (i === 0 || students[i].marks !== students[i - 1].marks) {
      rank = i + 1;
    }
    students[i].rank = rank;
  }
  return students;
}

function studentCount(count) {
  if (count === 1) return "1 student";
  return count + " students";
}

function classSummary() {
  if (loadError) return "Scores unavailable";
  if (ranked.length === 0) return "The podium is open!";

  let total = 0;
  for (const student of ranked) total += student.marks;
  const average = total / ranked.length;
  return `${studentCount(ranked.length)}  •  ${average.toFixed(1)} avg. score`;
}

function podiumButton(student, position) {
  const button = el("button", {
    className: "pod place" + position,
    title: student.name,
    ariaLabel: `Rank ${student.rank}, ${student.name}, ${student.marks} points`,
    onclick: () => openView(student.id),
  });
  const block = el("span", { className: "block" });
  block.append(
    el("b", { className: "place", textContent: "#" + student.rank }),
    el("strong", { textContent: student.name }),
    el("span", { textContent: student.marks + " pts" }),
  );
  button.append(avatar(student.id, position === 0), block);
  return button;
}

function renderArena() {
  ranked = rankStudents();
  $("summary").textContent = classSummary();

  const podium = $("podium");
  podium.replaceChildren();
  const leaders = ranked.slice(0, 3);
  for (let i = 0; i < leaders.length; i++) {
    podium.append(podiumButton(leaders[i], i));
  }
  if (leaders.length === 0) podium.append(avatar("P101", true));
  $("battleBtn").disabled = ranked.length < 2;
  renderList();
}

function meter(marks) {
  const fill = el("i");
  fill.style.width = marks + "%";
  if (marks >= 90) fill.style.background = "var(--mint)";
  else if (marks >= 75) fill.style.background = "var(--sky)";
  else if (marks >= 60) fill.style.background = "var(--nb-yellow)";
  else fill.style.background = "var(--pink)";
  return el("span", { className: "meter" }, fill);
}

function searchAndSort() {
  // Work on a separate list so search and sorting never change course ranks.
  const query = $("findId").value.trim().toLowerCase();
  const list = [];
  for (const student of ranked) {
    const name = student.name.toLowerCase();
    const id = student.id.toLowerCase();
    if (name.includes(query) || id.includes(query)) list.push(student);
  }

  // The default "high" order is already set by rankStudents().
  const sortBy = $("sortBy").value;
  if (sortBy === "low") list.sort((a, b) => a.marks - b.marks);
  if (sortBy === "name") list.sort((a, b) => a.name.localeCompare(b.name));
  if (sortBy === "id") list.sort((a, b) => a.id.localeCompare(b.id));
  if (sortBy === "age") list.sort((a, b) => a.age - b.age);
  if (sortBy === "old") list.sort((a, b) => b.age - a.age);
  return list;
}

function studentRow(student) {
  const row = el("button", {
    className: "line player",
    onclick: () => openView(student.id),
  });
  if (student.id === state.highlight) row.classList.add("flash");

  const identity = el("span", { className: "identity" });
  identity.append(avatar(student.id), el("strong", { textContent: student.name }));

  const points = el("span", { className: "points" });
  points.append(meter(student.marks), el("b", { textContent: student.marks }));

  row.append(
    el("b", { className: "rank", textContent: "#" + student.rank }),
    identity,
    el("span", { className: "subject", textContent: student.course }),
    points,
    gradeBadge(student.marks),
    el("span", { className: "arrow", ariaHidden: "true", textContent: "↗" }),
  );
  return row;
}

function showEmptyState() {
  const button = $("emptyBtn");
  if (loadError) {
    $("emptyTitle").textContent = "Can't load students";
    $("emptyText").textContent = loadError.message;
    button.textContent = "Try again";
    button.onclick = refresh;
  } else if (state.everyone.length > 0) {
    $("emptyTitle").textContent = "No matches";
    $("emptyText").textContent = "Try another name, ID or course.";
    button.textContent = "Clear filters";
    button.onclick = resetFilters;
  } else {
    $("emptyTitle").textContent = "First place is up for grabs";
    $("emptyText").textContent = "Register your first student to start the leaderboard.";
    button.textContent = "Add student";
    button.onclick = () => openForm();
  }
}

function renderList() {
  const list = searchAndSort();
  const pages = Math.max(1, Math.ceil(list.length / state.limit));
  state.page = Math.min(state.page, pages);

  // Page 2 with 10 rows starts at array index 10. The end index is excluded.
  const start = (state.page - 1) * state.limit;
  const end = Math.min(start + state.limit, list.length);
  const rows = $("rows");
  rows.replaceChildren();
  for (let i = start; i < end; i++) {
    rows.append(studentRow(list[i]));
  }
  state.highlight = null;

  $("empty").hidden = list.length > 0;
  if (list.length === 0) {
    showEmptyState();
    $("range").textContent = "";
  } else {
    $("range").textContent = `${start + 1}–${end} of ${studentCount(list.length)}`;
  }
  $("prevBtn").disabled = state.page <= 1;
  $("nextBtn").disabled = state.page >= pages;
}

/* ---------- View one student ---------- */

async function openView(id) {
  try {
    const student = await request(studentPath("/student", id));
    state.selected = student;
    $("portrait").replaceChildren(avatar(student.id), meter(student.marks));
    $("viewName").textContent = student.name;
    $("viewMarks").textContent = student.marks;
    gradeBadge(student.marks, $("viewGrade"));
    const entries = [
      ["Student ID", student.id],
      ["Course", student.course],
      ["Age", student.age],
      ["Email", student.email],
    ];
    const details = $("viewList");
    details.replaceChildren();
    for (const [label, value] of entries) {
      details.append(el("dt", { textContent: label }));
      details.append(el("dd", { textContent: value }));
    }
    $("viewDialog").showModal();
  } catch (error) {
    toast(error.message, "error");
    if (error.status === 404) refresh();
  }
}

/* ---------- Add and edit ---------- */

const form = $("studentForm");
const FIELDS = ["id", "name", "email", "course", "age", "marks"];

function openForm(student = null) {
  state.editing = student;
  form.reset();
  clearErrors();
  if (student) {
    for (const key of FIELDS) form.elements[key].value = student[key];
  }
  form.elements.id.readOnly = Boolean(student);
  $("formTitle").textContent = student ? "Edit student" : "Add student";
  $("saveBtn").textContent = student ? "Save changes" : "Add student";
  updatePreview();
  $("formDialog").showModal();
  form.elements[student ? "name" : "id"].focus();
}

function updatePreview() {
  const { value } = form.elements.marks;
  const marks = Number(value);
  $("gradePreview").textContent =
    value !== "" && marks >= 0 && marks <= 100 ? gradeFor(marks) : "–";
}

function setError(key, message) {
  const input = form.elements[key];
  input.setAttribute("aria-invalid", String(Boolean(message)));
  input.parentElement.querySelector("small").textContent = message;
}

function clearErrors() {
  for (const key of FIELDS) setError(key, "");
  $("formError").hidden = true;
}

function readForm() {
  const value = (key) => form.elements[key].value.trim();
  return {
    id: value("id"),
    name: value("name").replace(/\s+/g, " "),
    email: value("email"),
    course: value("course"),
    age: value("age"),
    marks: value("marks"),
  };
}

// Mirrors the Pydantic rules so most mistakes are caught before sending
function validate(data) {
  const wholeBetween = (v, min, max) =>
    v !== "" && Number.isInteger(Number(v)) && v >= min && v <= max;
  const errors = {};
  if (!state.editing) {
    if (!data.id) errors.id = "Enter an ID.";
    else if (/[\/\\]/.test(data.id)) errors.id = "An ID can't contain slashes.";
  }
  if (data.name.length < 2 || data.name.length > 50)
    errors.name = "Use 2 to 50 characters.";
  else if (!/^[\p{L} ]+$/u.test(data.name))
    errors.name = "Use letters and spaces only.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email))
    errors.email = "Enter an email like name@college.edu.";
  if (!data.course || data.course.length > 50)
    errors.course = "Enter a course, up to 50 characters.";
  if (!wholeBetween(data.age, 1, 100)) errors.age = "Whole number, 1 to 100.";
  if (!wholeBetween(data.marks, 0, 100))
    errors.marks = "Whole number, 0 to 100.";
  return errors;
}

function showFieldErrors(errors) {
  let firstInvalidField = null;
  for (const key of Object.keys(errors)) {
    if (!FIELDS.includes(key)) continue;
    setError(key, errors[key]);
    if (!firstInvalidField) firstInvalidField = form.elements[key];
  }
  if (!firstInvalidField) return false;
  firstInvalidField.focus();
  return true;
}

// The API accepts partial updates. Keep the ID in the URL and send only changed fields.
function changedFields(original, updated) {
  const changes = {};
  for (const key of FIELDS) {
    if (key !== "id" && updated[key] !== original[key]) {
      changes[key] = updated[key];
    }
  }
  return changes;
}

async function saveStudent(event) {
  event.preventDefault();
  clearErrors();
  const data = readForm();
  if (showFieldErrors(validate(data))) return;
  // Even number inputs return strings. Convert before comparing against API values.
  data.age = Number(data.age);
  data.marks = Number(data.marks);

  const editing = state.editing;
  let path = "/CreateStudent";
  let method = "POST";
  let body = data;
  if (editing) {
    path = studentPath("/UpdateStudent", editing.id);
    method = "PUT";
    body = changedFields(editing, data);
    if (Object.keys(body).length === 0) {
      $("formDialog").close();
      toast("No changes to save.");
      return;
    }
  }

  // Block double submissions until finally restores the button, even on errors.
  $("saveBtn").disabled = true;
  try {
    const saved = await request(path, method, body);
    $("formDialog").close();
    state.highlight = saved.id;
    toast(editing ? `Saved changes to ${saved.name}.` : `Added ${saved.name}.`);
    await refresh();
  } catch (error) {
    if (!showFieldErrors(error.fields || {})) {
      $("formError").textContent = error.message;
      $("formError").hidden = false;
      $("formError").scrollIntoView({ block: "nearest" });
    }
  } finally {
    $("saveBtn").disabled = false;
  }
}

form.addEventListener("submit", saveStudent);
form.elements.marks.addEventListener("input", updatePreview);
form.addEventListener("input", (e) => {
  if (FIELDS.includes(e.target.name)) setError(e.target.name, "");
});

/* ---------- Delete ---------- */

function openDelete(student) {
  state.selected = student;
  $("deleteText").textContent =
    `${student.name} (${student.id}) will be removed from ${demo ? "this demo" : "the database"}. This can't be undone.`;
  $("deleteDialog").showModal();
}

$("confirmDelete").addEventListener("click", async () => {
  const { id, name } = state.selected;
  $("confirmDelete").disabled = true;
  try {
    await request(studentPath("/DeleteStudent", id), "DELETE");
    toast(`Deleted ${name}.`);
  } catch (error) {
    toast(error.message, "error");
  } finally {
    $("confirmDelete").disabled = false;
    $("deleteDialog").close();
    refresh();
  }
});

/* ---------- Controls ---------- */

function resetFilters() {
  state.course = "";
  $("course").value = "";
  $("findId").value = "";
  $("sortBy").value = "high";
  state.page = 1;
  renderArena();
}

$("course").onchange = (e) => {
  state.course = e.target.value;
  state.page = 1;
  renderArena();
};
function showFirstPage() {
  state.page = 1;
  renderList();
}

$("findId").oninput = showFirstPage;
$("sortBy").onchange = showFirstPage;
$("limit").onchange = (event) => {
  state.limit = Number(event.target.value);
  showFirstPage();
};
$("prevBtn").onclick = () => {
  state.page--;
  renderList();
};
$("nextBtn").onclick = () => {
  state.page++;
  renderList();
};

/* ---------- Head to head ---------- */

function comparisonCard(student, isWinner) {
  const card = el("div");
  card.append(
    avatar(student.id, isWinner),
    el("strong", { textContent: student.marks + " pts" }),
    meter(student.marks),
    el("span", { textContent: student.course }),
  );
  return card;
}

function compare() {
  const left = ranked[$("left").selectedIndex];
  const right = ranked[$("right").selectedIndex];
  let message;
  if (left === right) {
    message = "Pick two different students.";
  } else if (left.marks === right.marks) {
    message = "It's a tie!";
  } else {
    const winner = left.marks > right.marks ? left : right;
    const difference = Math.abs(left.marks - right.marks);
    const unit = difference === 1 ? "point" : "points";
    message = `${winner.name} leads by ${difference} ${unit}`;
  }

  $("duel").replaceChildren(
    comparisonCard(left, left.marks > right.marks),
    comparisonCard(right, right.marks > left.marks),
    el("p", { textContent: message }),
  );
}

$("battleBtn").onclick = () => {
  for (const key of ["left", "right"]) {
    const select = $(key);
    select.replaceChildren();
    for (const student of ranked) {
      select.append(new Option(student.name + " · " + student.id, student.id));
    }
    select.onchange = compare;
  }
  $("right").selectedIndex = 1;
  compare();
  $("battleDialog").showModal();
};
$("shuffle").onclick = () => {
  // Moving 1 to n-1 positions around the array always picks a different student.
  const n = ranked.length;
  const i = Math.floor(Math.random() * n);
  $("left").selectedIndex = i;
  $("right").selectedIndex = (i + 1 + Math.floor(Math.random() * (n - 1))) % n;
  compare();
};

$("addBtn").addEventListener("click", () => openForm());
$("viewEdit").addEventListener("click", () => {
  $("viewDialog").close();
  openForm(state.selected);
});
$("viewDelete").addEventListener("click", () => {
  $("viewDialog").close();
  openDelete(state.selected);
});

if (!demo)
  $("statusBtn").addEventListener("click", () => {
    $("apiUrl").value = state.api;
    $("serverDialog").showModal();
  });
$("serverForm").addEventListener("submit", (event) => {
  event.preventDefault();
  state.api = $("apiUrl").value.trim().replace(/\/+$/, "");
  storage.set("serverUrl", state.api);
  $("serverDialog").close();
  resetFilters();
  refresh();
});

for (const dialog of document.querySelectorAll("dialog")) {
  for (const button of dialog.querySelectorAll("[data-close]")) {
    button.addEventListener("click", () => dialog.close());
  }
  // Click on the backdrop closes, except on the student form (avoids losing typed data)
  if (dialog.id !== "formDialog") {
    dialog.addEventListener("click", (e) => {
      const box = dialog.getBoundingClientRect();
      const outside =
        e.clientX < box.left ||
        e.clientX > box.right ||
        e.clientY < box.top ||
        e.clientY > box.bottom;
      if (e.target === dialog && outside) dialog.close();
    });
  }
}

if (demo) {
  $("statusText").textContent = "Demo";
  $("statusBtn").title = "Demo students reset on reload. Return to live data";
  $("statusBtn").ariaLabel = "Return to live data";
  $("statusBtn").onclick = () => location.assign(location.pathname);
  $("switchMode").href = location.pathname;
  $("switchMode").textContent =
    "Demo changes reset on reload · Return to live data";
}
// Start the first load after all controls and the demo mode flag are ready.
refresh();
