const form = document.getElementById("advanced-filters");
const error = document.getElementById("filter-error");
const ranges = ["year_min", "year_max", "rating_min", "rating_max"];
export const sortLabels = {
  popular: "Nhiều lượt đánh giá", rating: "Điểm trung bình cao",
  recent: "Năm ra mắt gần nhất", title: "Tên phim A–Z"
};

export function sortOptions(state) {
  const sort = state.get("sort");
  const votes = Number(state.get("votes_min"));
  return {
    sort: Object.hasOwn(sortLabels, sort) ? sort : "popular",
    votes_min: Number.isInteger(votes) && votes > 0 && votes <= 2147483647 ? votes : 0
  };
}
const genres = {
  Action:"Hành động", Adventure:"Phiêu lưu", Animation:"Hoạt hình", Children:"Thiếu nhi",
  Comedy:"Hài", Crime:"Tội phạm", Documentary:"Tài liệu", Drama:"Chính kịch", Fantasy:"Kỳ ảo",
  "Film-Noir":"Phim noir", Horror:"Kinh dị", IMAX:"IMAX", Musical:"Ca nhạc", Mystery:"Bí ẩn",
  Romance:"Tình cảm", "Sci-Fi":"Viễn tưởng", Thriller:"Giật gân", War:"Chiến tranh", Western:"Cao bồi"
};

export const genreLabel = name => Object.hasOwn(genres, name) ? genres[name] : name;

export function showGenres(container, available, selected) {
  const names = [...new Set([...available, ...selected])];
  names.sort((a, b) => genreLabel(a).localeCompare(genreLabel(b), "vi"));
  const signature = JSON.stringify(names);
  if (container.dataset.names !== signature) {
    container.replaceChildren(...names.map(name => {
      const label = document.createElement("label");
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.name = "genre";
      checkbox.value = name;
      label.append(checkbox, genreLabel(name));
      return label;
    }));
    container.dataset.names = signature;
  }
  for (const input of container.querySelectorAll("input")) input.checked = selected.includes(input.value);
}

export function advancedValues(state) {
  const values = {};
  for (const name of ranges) {
    const value = state.get(name) || (name.startsWith("year_") && state.get("year"));
    if (value) values[name] = value;
  }
  return values;
}

export function showAdvancedFilters(state, catalog, selected) {
  const fields = form.elements;
  fields.q.value = state.get("q") || "";
  fields.year_min.placeholder = catalog.years.at(-1) || "";
  fields.year_max.placeholder = catalog.years[0] || "";
  const values = advancedValues(state);
  for (const name of ranges) fields[name].value = values[name] || "";
  const {sort, votes_min} = sortOptions(state);
  fields.sort.value = sort;
  fields.votes_min.value = votes_min || "";
  error.textContent = "";

  showGenres(document.getElementById("filter-genres"), catalog.genres, selected);
  form.hidden = false;
}

export function bindAdvancedFilters(navigate) {
  form.addEventListener("input", () => { error.textContent = ""; });
  form.addEventListener("submit", event => {
    event.preventDefault();
    const data = new FormData(form);
    const {sort, votes_min} = sortOptions(data);
    const changes = {q: data.get("q").trim(), genre: data.getAll("genre"), year: null,
      sort: sort === "popular" ? null : sort, votes_min: votes_min || null, page: null};
    for (const name of ranges) {
      const value = data.get(name).trim().replace(",", ".");
      if (value && name.startsWith("rating_") && (!/^(\d+(\.\d*)?|\.\d+)$/.test(value) || Number(value) > 5)) {
        error.textContent = "Nhập điểm từ 0 đến 5, ví dụ 3,5.";
        form.elements[name].focus();
        return;
      }
      changes[name] = value ? String(Number(value)) : null;
    }
    for (const [min, max, label] of [
      ["year_min", "year_max", "Năm bắt đầu phải nhỏ hơn hoặc bằng năm kết thúc."],
      ["rating_min", "rating_max", "Điểm tối thiểu phải nhỏ hơn hoặc bằng điểm tối đa."],
    ]) {
      if (changes[min] && changes[max] && Number(changes[min]) > Number(changes[max])) {
        error.textContent = label;
        form.elements[max].focus();
        return;
      }
    }
    navigate(changes, "results");
  });
  document.getElementById("reset-advanced").addEventListener("click", () => {
    navigate({q: null, genre: null, year: null, year_min: null, year_max: null,
      rating_min: null, rating_max: null, votes_min: null, sort: null, page: null});
  });
}
