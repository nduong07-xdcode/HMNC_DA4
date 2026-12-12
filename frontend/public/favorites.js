// Store each movie separately so changes to different movies in other tabs are independent.
const prefix = "moviematch.favorite.v1.";
const movies = new Map();

function loadMovie(key, raw) {
  const id = Number(key.slice(prefix.length));
  movies.delete(id);
  if (!raw) return;
  try {
    const film = JSON.parse(raw);
    if (Number.isSafeInteger(id) && id > 0 && film?.movie_id === id &&
        typeof film.title === "string" && Array.isArray(film.genres) &&
        film.genres.every(g => typeof g === "string") && Number.isInteger(film.rating_count) &&
        (film.year === null || Number.isInteger(film.year)) &&
        (film.average_rating === null || Number.isFinite(film.average_rating)) &&
        Number.isFinite(film.savedAt)) movies.set(id, film);
  } catch { /* Other saved movies are still usable if one entry is corrupt. */ }
}

try {
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key?.startsWith(prefix)) loadMovie(key, localStorage.getItem(key));
  }
} catch { /* Browsers can disable storage. Report write failures when the user tries to save. */ }

export const favoriteCount = () => movies.size;
export const isFavorite = id => movies.has(id);
export const favoriteMovies = () => [...movies.values()].sort((a, b) => b.savedAt - a.savedAt);

export function setFavorite(film, save) {
  const {movie_id, title, year, genres, rating_count, average_rating} = film;
  const key = prefix + movie_id;
  if (save) {
    const snapshot = {movie_id, title, year, genres, rating_count, average_rating, savedAt: Date.now()};
    localStorage.setItem(key, JSON.stringify(snapshot));
    movies.set(movie_id, snapshot);
  } else {
    localStorage.removeItem(key);
    movies.delete(movie_id);
  }
}

export function onFavoritesStorageChange(listener) {
  window.addEventListener("storage", event => {
    if (event.storageArea !== localStorage) return;
    if (event.key === null) movies.clear();
    else if (event.key.startsWith(prefix)) loadMovie(event.key, localStorage.getItem(event.key));
    else return;
    listener();
  });
}
