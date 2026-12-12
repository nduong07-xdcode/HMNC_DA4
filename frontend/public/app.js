const $ = (id) => document.getElementById(id);
const api = window.MOVIEMATCH_API_URL.replace(/\/$/, "");
const number = new Intl.NumberFormat("vi-VN");
const rating = new Intl.NumberFormat("vi-VN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const genres = { Action:"Hành động", Adventure:"Phiêu lưu", Animation:"Hoạt hình", Children:"Thiếu nhi", Comedy:"Hài", Crime:"Tội phạm", Documentary:"Tài liệu", Drama:"Chính kịch", Fantasy:"Kỳ ảo", "Film-Noir":"Phim noir", Horror:"Kinh dị", IMAX:"IMAX", Musical:"Ca nhạc", Mystery:"Bí ẩn", Romance:"Tình cảm", "Sci-Fi":"Viễn tưởng", Thriller:"Giật gân", War:"Chiến tranh", Western:"Cao bồi" };
const perPage = 8;
let inFlight;
let modelList;
let catalog;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function action(label, fn, className) {
  const node = el("button", className, label);
  node.type = "button";
  node.addEventListener("click", fn);
  return node;
}

async function get(path, signal) {
  const deadline = AbortSignal.timeout(window.MOVIEMATCH_API_TIMEOUT_MS ?? 16000);
  const res = await fetch(api + path, { signal: AbortSignal.any([signal, deadline]) });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(typeof err.detail === "string" ? err.detail : "Yêu cầu chưa thực hiện được.");
  }
  return res.json();
}

const params = () => new URLSearchParams(location.search);
function address(changes) {
  const url = new URL(location.href);
  url.hash = "";
  for (const [key, value] of Object.entries(changes)) {
    if (value) url.searchParams.set(key, value);
    else url.searchParams.delete(key);
  }
  return url;
}

function navigate(changes, scrollTo) {
  history.pushState(null, "", address(changes));
  render(scrollTo);
}

function linkToMovie(movie, model) {
  const link = el("a", "film-link", movie.title);
  const changes = { movie: String(movie.movie_id), model };
  link.href = address(changes).href;
  link.addEventListener("click", (event) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(changes, "top");
  });
  return link;
}

function notice(target, message, retry = false) {
  const box = el("div", "notice");
  box.append(el("span", "", message));
  if (retry) box.append(action("Thử lại", () => render(), "text-button"));
  target.replaceChildren(box);
}

function table(items, ranked, model = "") {
  const wrap = el("div", "film-list");
  const header = el("div", "list-labels film-row");
  for (const name of [ranked ? "Hạng" : "Năm", "Tên phim", ranked ? "Tương đồng" : "Thể loại", "Điểm phim", ""]) {
    header.append(el("span", "", name));
  }
  wrap.append(header);
  for (const film of items) {
    const row = el("article", "film-row");
    row.append(el("span", "year", ranked ? String(film.rank).padStart(2, "0") : film.year || "—"));
    const title = el("div", "film-name");
    const a = linkToMovie(film, model);
    title.append(a);
    const labels = film.genres.map(g => genres[g] || g);
    const mobileMeta = [ranked ? film.year : "", labels.join(" · ")].filter(Boolean).join("  /  ");
    title.append(el("small", ranked ? "detail-meta" : "mobile-meta", mobileMeta));
    row.append(title);
    const attr = el("div", "attribute");
    if (ranked) {
      attr.append(el("strong", "score", film.similarity.toLocaleString("vi-VN", {maximumFractionDigits:3, minimumFractionDigits:3})));
      if (film.common_raters !== null) attr.append(el("small", "", number.format(film.common_raters) + " người chấm chung"));
    } else {
      attr.textContent = labels.slice(0, 2).join(" · ") || "Chưa phân loại";
      attr.title = labels.join(" · ");
    }
    const stars = el("div", "rating");
    stars.append(el("span", "star", "★"), document.createTextNode(film.average_rating === null ? " —" : " " + rating.format(film.average_rating)));
    stars.append(el("small", "", number.format(film.rating_count) + " lượt"));
    const arrow = el("span", "arrow", "↗");
    arrow.setAttribute("aria-hidden", "true");
    row.append(attr, stars, arrow);
    // The actual anchor covers the row via CSS, preserving native link behavior.
    wrap.append(row);
  }
  if (ranked) wrap.classList.add("ranked");
  return wrap;
}

function pageButtons(current, total) {
  const pages = Math.ceil(total / perPage);
  const bar = $("pagination");
  bar.replaceChildren();
  if (pages <= 1) return;
  const change = page => navigate({ page: page === 1 ? null : String(page) }, "library");
  const prev = action("← Trước", () => change(current - 1));
  const next = action("Sau →", () => change(current + 1));
  prev.disabled = current === 1;
  next.disabled = current >= pages;
  bar.append(prev, el("span", "", "Trang " + number.format(current) + " / " + number.format(pages)), next);
}

async function showLibrary(signal) {
  const state = params(), query = state.get("q") || "", genre = state.get("genre") || "";
  const requested = Number(state.get("page") || 1);
  const page = Number.isSafeInteger(requested) && requested > 0 && requested <= 100000 ? requested : 1;
  $("query").value = query;
  $("pagination").replaceChildren();
  $("library-title").textContent = query ? "Kết quả tìm kiếm" : "Thư viện phim";
  $("summary").textContent = "Đang tải danh mục…";
  notice($("catalog-results"), "Đang tìm phim…");
  const args = new URLSearchParams({ q:query, genre, offset:String((page - 1) * perPage), limit:String(perPage) });
  const [results, stats] = await Promise.all([get("/api/movies?" + args, signal),
    catalog || get("/api/catalog", signal)]);
  if (signal.aborted) return;
  catalog = stats;
  const options = [new Option("Tất cả thể loại", ""), ...stats.genres.map(g => new Option(genres[g] || g, g))];
  $("genre").replaceChildren(...options);
  $("genre").value = genre;
  const last = Math.max(1, Math.ceil(results.total / perPage));
  if (page > last) {
    history.replaceState(null, "", address({page: last > 1 ? String(last) : null}));
    return render();
  }
  $("summary").textContent = number.format(results.total) + (query ? ' phim khớp với “' + query + '”' : " phim") + " · Xếp theo số lượt đánh giá";
  if (results.items.length) $("catalog-results").replaceChildren(table(results.items, false));
  else notice($("catalog-results"), "Không tìm thấy phim. Hãy thử tên ngắn hơn hoặc đổi thể loại.");
  pageButtons(page, results.total);
}

async function showDetail(id, signal) {
  const state = params();
  $("back").href = address({movie:null, model:null});
  $("source").replaceChildren(el("h1", "", "Đang tải phim…"));
  $("rankings").replaceChildren();
  $("models").replaceChildren();
  $("model-description").textContent = "";
  const [film, models] = await Promise.all([get("/api/movies/" + encodeURIComponent(id), signal),
    modelList || get("/api/models", signal)]);
  if (signal.aborted) return;
  modelList = models;
  const selected = models.find(m => m.id === state.get("model")) || models[0];
  document.title = film.title + " · MovieMatch";
  const source = $("source"), meta = el("p", "source-meta");
  meta.textContent = [film.year, ...film.genres.map(g => genres[g] || g)].filter(Boolean).join("  ·  ");
  const stats = el("p", "source-stats", film.average_rating === null ? "Chưa có đánh giá" :
    "★ " + rating.format(film.average_rating) + " / 5   ·   " + number.format(film.rating_count) + " lượt đánh giá");
  source.replaceChildren(meta, el("h1", "", film.title), stats);
  if (!selected) return notice($("rankings"), "Chưa cấu hình mô hình gợi ý.");
  $("model-description").textContent = selected.description;
  for (const model of models) {
    const btn = action(model.name, () => navigate({model:model.id}));
    btn.setAttribute("aria-pressed", String(selected.id === model.id));
    $("models").append(btn);
  }
  notice($("rankings"), "Đang lấy gợi ý…");
  const result = await get("/api/movies/" + encodeURIComponent(id) + "/similar?model=" + encodeURIComponent(selected.id), signal);
  if (signal.aborted) return;
  if (result.items.length) $("rankings").replaceChildren(table(result.items, true, selected.id));
  else notice($("rankings"), "Mô hình này chưa có đủ dữ liệu cho phim đã chọn. Bạn có thể thử một mô hình khác.");
}

async function render(scrollTo) {
  inFlight?.abort();
  inFlight = new AbortController();
  const signal = inFlight.signal, id = params().get("movie");
  $("discovery").hidden = Boolean(id);
  $("detail").hidden = !id;
  document.title = "MovieMatch · Khám phá phim";
  if (scrollTo === "top") window.scrollTo(0, 0);
  if (scrollTo === "library") $("library").scrollIntoView();
  try {
    if (id) await showDetail(id, signal);
    else await showLibrary(signal);
  } catch (err) {
    if (signal.aborted) return;
    const msg = err instanceof TypeError || err.name === "TimeoutError" ? "Chưa kết nối được API. Vui lòng thử lại." : err.message;
    if (id && !$("models").children.length) $("source").replaceChildren(el("h1", "", "Không tải được phim"));
    if (!id) $("summary").textContent = "";
    notice($(id ? "rankings" : "catalog-results"), msg, true);
  }
}

function search(query) {
  navigate({ q: query.trim(), genre:null, page:null, movie:null, model:null }, "library");
}
$("search").addEventListener("submit", event => { event.preventDefault(); search($("query").value); });
document.querySelectorAll(".examples button").forEach(b => b.addEventListener("click", () => search(b.textContent)));
$("genre").addEventListener("change", () => navigate({genre:$("genre").value, page:null}, "library"));
$("back").addEventListener("click", event => { event.preventDefault(); navigate({movie:null, model:null}, "library"); });
$("library-link").addEventListener("click", event => {
  event.preventDefault();
  navigate({movie:null, model:null, q:null, page:null, genre:null}, "library");
});
$("docs").href = api + "/docs";
window.addEventListener("popstate", () => render());
render();
