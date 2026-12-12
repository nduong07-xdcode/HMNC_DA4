import { favoriteCount, favoriteMovies, isFavorite, onFavoritesStorageChange, setFavorite } from "./favorites.js";
import { advancedValues, bindAdvancedFilters, genreLabel, showAdvancedFilters, showGenres } from "./filters.js";

const $ = (id) => document.getElementById(id);
const api = window.MOVIEMATCH_API_URL.replace(/\/$/, "");
const number = new Intl.NumberFormat("vi-VN");
const rating = new Intl.NumberFormat("vi-VN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const perPage = 8;
const viewTitles = {filters:"Bộ lọc phim", favorites:"Phim yêu thích", recommendations:"Gợi ý cho bạn"};
const modelNames = {collaborative:"Lọc cộng tác", content:"Theo nội dung"};
let inFlight;
let modelList;
let catalog;
let suggestions;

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

async function request(path, signal, body) {
  const deadline = AbortSignal.timeout(window.MOVIEMATCH_API_TIMEOUT_MS ?? 16000);
  const options = { signal: AbortSignal.any([signal, deadline]) };
  if (body) {
    options.method = "POST";
    options.headers = {"Content-Type": "application/json"};
    options.body = JSON.stringify(body);
  }
  const res = await fetch(api + path, options);
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(typeof err.detail === "string" ? err.detail : "Yêu cầu chưa thực hiện được.");
  }
  return res.json();
}

const params = () => new URLSearchParams(location.search);
function currentView() {
  const view = params().get("view");
  return Object.hasOwn(viewTitles, view) ? view : "library";
}

function address(changes) {
  const url = new URL(location.href);
  url.hash = "";
  for (const [key, value] of Object.entries(changes)) {
    url.searchParams.delete(key);
    if (Array.isArray(value)) value.forEach(item => url.searchParams.append(key, item));
    else if (value) url.searchParams.set(key, value);
  }
  return url;
}

function navigate(changes, scrollTo) {
  $("favorite-message").textContent = "";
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

let messageTimer;

function paintFavorite(button) {
  const saved = isFavorite(Number(button.dataset.favorite));
  const label = saved ? "Bỏ khỏi yêu thích" : "Thêm vào yêu thích";
  button.setAttribute("aria-pressed", String(saved));
  button.setAttribute("aria-label", "Yêu thích · " + button.dataset.title);
  button.title = label + " · " + button.dataset.title;
  button.textContent = saved ? "♥" : "♡";
  if (button.classList.contains("with-label")) button.append(el("span", "", saved ? "Đã yêu thích" : label));
}

function refreshFavorites() {
  suggestions = null;
  $("favorite-count").textContent = number.format(favoriteCount());
  if (["favorites", "recommendations"].includes(currentView()) && !params().has("movie")) render();
  else document.querySelectorAll("button[data-favorite]").forEach(paintFavorite);
}

function favoriteButton(film, withLabel = false) {
  const button = action("", () => {
    const save = !isFavorite(film.movie_id);
    let message = (save ? "Đã thêm vào yêu thích · " : "Đã bỏ khỏi yêu thích · ") + film.title;
    try {
      setFavorite(film, save);
    } catch {
      message = "Trình duyệt chưa lưu được thay đổi. Hãy kiểm tra quyền hoặc dung lượng lưu trữ.";
    }
    refreshFavorites();
    clearTimeout(messageTimer);
    $("favorite-message").textContent = message;
    messageTimer = setTimeout(() => { $("favorite-message").textContent = ""; }, 3500);
    if (!button.isConnected) $(currentView() + "-link").focus({preventScroll:true});
  }, withLabel ? "favorite-button with-label" : "favorite-button");
  button.dataset.favorite = film.movie_id;
  button.dataset.title = film.title;
  paintFavorite(button);
  return button;
}

function table(items, ranked, model = "") {
  const wrap = el("div", "film-list");
  const header = el("div", "list-labels film-row");
  for (const name of [ranked ? "Hạng" : "Năm", "Tên phim", ranked ? "Tương đồng" : "Thể loại", "Điểm phim", "Lưu"]) {
    header.append(el("span", "", name));
  }
  wrap.append(header);
  for (const film of items) {
    const row = el("article", "film-row");
    row.append(el("span", "year", ranked ? String(film.rank).padStart(2, "0") : film.year || "—"));
    const title = el("div", "film-name");
    const a = linkToMovie(film, model);
    title.append(a);
    const labels = film.genres.map(genreLabel);
    const mobileMeta = [ranked ? film.year : "", labels.join(" · ")].filter(Boolean).join("  /  ");
    title.append(el("small", ranked ? "detail-meta" : "mobile-meta", mobileMeta));
    if (film.reason) title.append(el("small", "reason", film.reason));
    row.append(title);
    const attr = el("div", "attribute");
    if (ranked) {
      attr.append(el("strong", "score", film.similarity.toLocaleString("vi-VN", {maximumFractionDigits:3, minimumFractionDigits:3})));
      if (film.common_raters !== null) attr.append(el("small", "", number.format(film.common_raters) + " người chấm chung"));
    } else {
      attr.textContent = labels.join(" · ") || "Chưa phân loại";
    }
    const stars = el("div", "rating");
    stars.append(el("span", "star", "★"), document.createTextNode(film.average_rating === null ? " —" : " " + rating.format(film.average_rating)));
    stars.append(el("small", "", number.format(film.rating_count) + " lượt"));
    row.append(attr, stars, favoriteButton(film));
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
  const change = page => navigate({ page: page === 1 ? null : String(page) },
    currentView() === "filters" ? "results" : "library");
  const prev = action("← Trước", () => change(current - 1));
  const next = action("Sau →", () => change(current + 1));
  prev.disabled = current === 1;
  next.disabled = current >= pages;
  bar.append(prev, el("span", "", "Trang " + number.format(current) + " / " + number.format(pages)), next);
}

function showFilters(facets, selected, year) {
  $("filter-bar").hidden = !facets.genres.length && !facets.years?.length && !selected.length && !year;
  showGenres($("genre-options"), facets.genres, selected);
  $("genre-count").textContent = selected.length ? " (" + selected.length + ")" : "";
  const years = [...new Set([...(facets.years || []), ...(year ? [Number(year)] : [])])].sort((a,b) => b-a);
  $("year").replaceChildren(new Option("Tất cả", ""), ...years.map(y => new Option(y, y)));
  $("year").value = year;
  $("clear-filters").hidden = !year && !selected.length;
  $("active-genres").replaceChildren(...selected.map(name => {
    const label = genreLabel(name);
    const chip = action(label + " ×", () => navigate({genre:selected.filter(g => g !== name), page:null}), "genre-chip");
    chip.setAttribute("aria-label", "Bỏ thể loại " + label);
    return chip;
  }));
}

function suggestionReason(reasons, titles) {
  const first = reasons[0];
  if (reasons.every(reason => reason.source_id === first.source_id)) {
    const source = reasons.length > 1 ? "Cả hai mô hình" : modelNames[first.model];
    return "Vì bạn thích " + titles.get(first.source_id) + " · " + source;
  }
  return reasons.map(reason => modelNames[reason.model] + " từ " + titles.get(reason.source_id)).join(" · ");
}

async function recommendedMovies(saved, signal) {
  if (!saved.length) return [];
  if (!suggestions) {
    $("summary").textContent = "Đang tìm phim từ danh sách yêu thích…";
    notice($("catalog-results"), "Đang tổng hợp gợi ý từ hai mô hình…");
    const response = await request("/api/recommendations/favorites", signal, {
      movie_ids: saved.map(film => film.movie_id)
    });
    if (signal.aborted) return [];
    const titles = new Map(saved.map(film => [film.movie_id, film.title]));
    suggestions = {
      unavailable: response.unavailable,
      items: response.items.map(film => ({...film, reason: suggestionReason(film.reasons, titles)}))
    };
  }
  if (suggestions.unavailable.length) {
    const warning = $("model-warning");
    warning.hidden = false;
    warning.replaceChildren(modelNames[suggestions.unavailable[0]] + " đang tạm ngừng. ",
      action("Thử lại", () => { suggestions = null; render(); }, "text-button"));
  }
  return suggestions.items;
}

function localResults(films, selected, year, offset) {
  showFilters({
    genres: films.flatMap(film => film.genres),
    years: films.map(film => film.year).filter(Boolean)
  }, selected, year);
  const matches = films.filter(film => selected.every(g => film.genres.includes(g)) &&
    (!year || film.year === Number(year)));
  return {total: matches.length, items: matches.slice(offset, offset + perPage)};
}

async function catalogResults(state, selected, year, offset, signal) {
  const args = new URLSearchParams({q: state.get("q") || "", offset, limit: perPage});
  selected.forEach(name => args.append("genre", name));
  const advanced = currentView() === "filters";
  if (advanced) {
    for (const [key, value] of Object.entries(advancedValues(state))) args.set(key, value);
  } else if (year) args.set("year", year);

  $("summary").textContent = "Đang tìm phim…";
  if (!catalog) notice($("catalog-results"), "Đang tải danh mục…");
  const loadFilters = async () => {
    const stats = catalog || await request("/api/catalog", signal);
    if (signal.aborted) return;
    catalog = stats;
    if (advanced) showAdvancedFilters(state, stats, selected);
    else showFilters(stats, selected, year);
  };
  const [results] = await Promise.all([request("/api/movies?" + args, signal), loadFilters()]);
  return results;
}

function showEmptyResults(view) {
  const target = $("catalog-results");
  if (view === "recommendations" && !favoriteCount()) {
    $("summary").textContent = "Kết hợp lọc cộng tác và gợi ý theo nội dung.";
    notice(target, "Nhấn ♡ để lưu ít nhất một phim và nhận gợi ý theo sở thích.");
    target.firstChild.append(action("Mở thư viện phim", () => $("library-link").click()));
  } else if (view === "recommendations" && !suggestions.items.length) {
    notice(target, "Chưa có phim mới để gợi ý. Hãy thử thêm phim khác vào yêu thích.");
  } else if (view === "favorites" && !favoriteCount()) {
    notice(target, "Chưa có phim yêu thích. Nhấn ♡ bên cạnh một phim để lưu vào đây.");
  } else {
    notice(target, "Không tìm thấy phim phù hợp. Hãy thử đổi tên phim hoặc bộ lọc.");
  }
}

async function showLibrary(signal) {
  const state = params(), query = state.get("q") || "";
  const year = /^[1-9]\d{3}$/.test(state.get("year")) ? state.get("year") : "";
  const names = state.getAll("genre").map(name => name.trim());
  const selected = [...new Set(names.filter(name => name && name.length <= 40 && !name.includes("|")))].slice(0, 40);
  const view = currentView();
  const advanced = view === "filters";
  const requested = Number(state.get("page") || 1);
  const page = Number.isSafeInteger(requested) && requested > 0 && requested <= 100000 ? requested : 1;
  if ($("library").dataset.view !== view) {
    $("library").dataset.view = view;
    $("catalog-results").replaceChildren();
    $("genre-filter").open = false;
  }
  $("query").value = query;
  $("pagination").replaceChildren();
  $("library-title").textContent = viewTitles[view] || (query ? "Kết quả tìm kiếm" : "Thư viện phim");
  $("recommend-from-saved").hidden = view !== "favorites" || !favoriteCount();
  $("model-warning").hidden = true;
  $("filter-bar").hidden = true;
  $("active-genres").replaceChildren();
  $("clear-filters").hidden = true;
  $("advanced-filters").hidden = !advanced || !catalog;
  if (advanced) $("advanced-filters").after($("summary"));
  else $("library-title").after($("summary"));
  const offset = (page - 1) * perPage;
  let results, summary;
  if (view === "favorites" || view === "recommendations") {
    const saved = favoriteMovies();
    const films = view === "favorites" ? saved : await recommendedMovies(saved, signal);
    if (signal.aborted) return;
    results = localResults(films, selected, year, offset);
    if (view === "favorites") summary = " phim · Lưu trên trình duyệt này";
    else summary = " gợi ý từ " + number.format(saved.length) + " phim yêu thích";
  } else {
    results = await catalogResults(state, selected, year, offset, signal);
    if (signal.aborted) return;
    summary = (query ? ' phim khớp với “' + query + '”' : " phim") + " · Xếp theo số lượt đánh giá";
  }
  const last = Math.max(1, Math.ceil(results.total / perPage));
  if (page > last) {
    history.replaceState(null, "", address({page: last > 1 ? String(last) : null}));
    return render();
  }
  $("summary").textContent = number.format(results.total) + summary;
  if (results.items.length) $("catalog-results").replaceChildren(table(results.items, false));
  else showEmptyResults(view);
  pageButtons(page, results.total);
}

async function showDetail(id, signal) {
  const state = params();
  $("back").href = address({movie:null, model:null});
  $("back").textContent = "← Quay lại " + (viewTitles[currentView()] || "thư viện").toLowerCase();
  $("source").replaceChildren(el("h1", "", "Đang tải phim…"));
  $("rankings").replaceChildren();
  $("models").replaceChildren();
  $("model-description").textContent = "";
  const [film, models] = await Promise.all([request("/api/movies/" + encodeURIComponent(id), signal),
    modelList || request("/api/models", signal)]);
  if (signal.aborted) return;
  modelList = models;
  const selected = models.find(m => m.id === state.get("model")) || models[0];
  document.title = film.title + " · MovieMatch";
  const source = $("source"), meta = el("p", "source-meta");
  meta.textContent = [film.year, ...film.genres.map(genreLabel)].filter(Boolean).join("  ·  ");
  const stats = el("p", "source-stats", film.average_rating === null ? "Chưa có đánh giá" :
    "★ " + rating.format(film.average_rating) + " / 5   ·   " + number.format(film.rating_count) + " lượt đánh giá");
  source.replaceChildren(meta, el("h1", "", film.title), stats, favoriteButton(film, true));
  if (!selected) return notice($("rankings"), "Chưa cấu hình mô hình gợi ý.");
  $("model-description").textContent = selected.description;
  for (const model of models) {
    const btn = action(model.name, () => navigate({model:model.id}));
    btn.setAttribute("aria-pressed", String(selected.id === model.id));
    $("models").append(btn);
  }
  notice($("rankings"), "Đang lấy gợi ý…");
  const result = await request("/api/movies/" + encodeURIComponent(id) + "/similar?model=" + encodeURIComponent(selected.id), signal);
  if (signal.aborted) return;
  if (result.items.length) $("rankings").replaceChildren(table(result.items, true, selected.id));
  else notice($("rankings"), "Mô hình này chưa có đủ dữ liệu cho phim đã chọn. Bạn có thể thử một mô hình khác.");
}

async function render(scrollTo) {
  inFlight?.abort();
  inFlight = new AbortController();
  const signal = inFlight.signal, id = params().get("movie");
  const view = currentView();
  $("discovery").hidden = Boolean(id);
  $("detail").hidden = !id;
  document.querySelector(".hero").hidden = view !== "library";
  if (view !== "recommendations") suggestions = null;
  for (const name of Object.keys(viewTitles)) {
    const link = $(name + "-link");
    if (name === view) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  document.title = viewTitles[view] ? viewTitles[view] + " · MovieMatch" : "MovieMatch · Khám phá phim";
  if (scrollTo === "top") window.scrollTo(0, 0);
  if (scrollTo === "library") $("library").scrollIntoView();
  try {
    if (id) await showDetail(id, signal);
    else await showLibrary(signal);
    if (!signal.aborted && scrollTo === "results") $("summary").scrollIntoView({block:"start"});
  } catch (err) {
    if (signal.aborted) return;
    const msg = err instanceof TypeError || err.name === "TimeoutError" ? "Chưa kết nối được API. Vui lòng thử lại." : err.message;
    if (id && !$("models").children.length) $("source").replaceChildren(el("h1", "", "Không tải được phim"));
    if (!id) $("summary").textContent = "";
    notice($(id ? "rankings" : "catalog-results"), msg, true);
  }
}

function search(query) {
  navigate({ q: query.trim(), page:null, movie:null, model:null }, "library");
}
$("search").addEventListener("submit", event => { event.preventDefault(); search($("query").value); });
bindAdvancedFilters(navigate);
document.querySelectorAll(".examples button").forEach(b => b.addEventListener("click", () => search(b.textContent)));
$("genre-options").addEventListener("change", () => {
  const names = Array.from($("genre-options").querySelectorAll("input:checked"), input => input.value);
  navigate({genre:names, page:null});
});
$("year").addEventListener("change", () => navigate({year:$("year").value, page:null}));
$("clear-filters").addEventListener("click", () => navigate({genre:null, year:null, page:null}));
document.addEventListener("click", event => {
  if (!$("genre-filter").contains(event.target)) $("genre-filter").open = false;
});
function closeGenres() {
  $("genre-filter").open = false;
  $("genre-filter").querySelector("summary").focus();
}
$("close-genres").addEventListener("click", closeGenres);
$("genre-filter").addEventListener("toggle", event => {
  if (event.target.open) event.target.querySelector(".genre-panel").scrollIntoView({block:"nearest"});
});
$("genre-filter").addEventListener("keydown", event => {
  if (event.key === "Escape") closeGenres();
});
$("genre-filter").addEventListener("focusout", event => {
  if (event.relatedTarget && !$("genre-filter").contains(event.relatedTarget)) $("genre-filter").open = false;
});
$("back").addEventListener("click", event => {
  event.preventDefault();
  navigate({movie:null, model:null}, currentView() === "filters" ? "results" : "library");
});
for (const id of ["library-link", "filters-link", "favorites-link", "recommendations-link", "recommend-from-saved"]) {
  $(id).addEventListener("click", event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    const target = new URL(event.currentTarget.href);
    if (id === "filters-link" && currentView() === "library") {
      for (const [key, value] of params()) {
        if (["q", "genre", "year"].includes(key)) target.searchParams.append(key, value);
      }
    }
    $("favorite-message").textContent = "";
    history.pushState(null, "", target);
    render(id === "library-link" ? "library" : "top");
  });
}
$("favorite-count").textContent = number.format(favoriteCount());
onFavoritesStorageChange(refreshFavorites);
$("docs").href = api + "/docs";
window.addEventListener("popstate", () => render());
render();
