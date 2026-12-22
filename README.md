# MovieMatch · Đồ án 4

Ứng dụng gợi ý phim theo một phim do người xem chọn. Người xem có thể tìm theo một phần tiêu đề, xem điểm trung bình và chuyển giữa hai cách tính tương đồng.

Nhấn ♡ trong thư viện, trang chi tiết hoặc danh sách gợi ý để lưu phim vào **Yêu thích**. Nhấn ♥ để bỏ lưu. Danh sách được lưu trong `localStorage` của trình duyệt trên thiết bị đang dùng, không cần tài khoản.

Trong **Thư viện phim** và **Yêu thích**, chọn một hoặc nhiều thể loại rồi chọn năm ra mắt. Kết quả gồm các phim thuộc tất cả thể loại đã chọn và đúng năm nếu có chọn năm. **Xóa bộ lọc** giữ lại từ khóa tìm kiếm.

Tab **Bộ lọc** tìm trên toàn bộ thư viện theo tên, nhiều thể loại, khoảng năm ra mắt và khoảng điểm trung bình từ 0 đến 5. Có thể để trống một hoặc cả hai mốc. Các khoảng đều tính cả hai đầu. Phim thiếu năm hoặc điểm chỉ bị loại khi lọc theo trường tương ứng. Điểm thập phân có thể nhập bằng dấu phẩy hoặc dấu chấm.

Tab **Gợi ý cho bạn** lấy tất cả phim đã lưu trên trình duyệt làm đầu vào. Khi mở tab này, trình duyệt gửi danh sách mã phim đến backend để tính gợi ý. Backend xử lý trong từng yêu cầu và không lưu danh sách. Bên dưới mỗi phim có tên phim yêu thích và mô hình đã đề xuất. Danh sách cập nhật khi thêm hoặc bỏ yêu thích.

Trang **Khám phá** có ba bộ sưu tập. **Phổ biến** xếp theo số lượt đánh giá. **Điểm cao** xếp theo điểm trung bình với ít nhất 50 lượt đánh giá. **Năm ra mắt gần nhất** xếp theo năm trong MovieLens Latest Small, bản tháng 9/2018. Tab **Bộ lọc** cho phép đổi số lượt đánh giá tối thiểu và chọn thêm cách xếp theo tên phim A–Z. Trong trang chi tiết, bấm một nhãn thể loại để duyệt các phim cùng thể loại.

## Chạy bản đã huấn luyện

Từ thư mục gốc trong PowerShell, với Python 3.12:

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python -m pip install -r backend/requirements.txt -r models/collaborative/requirements.txt -r models/content/requirements.txt
.\.venv\Scripts\python scripts/serve.py
```

Mở [MovieMatch](http://127.0.0.1:5173). Tìm **Toy Story**, chọn bản năm 1995, rồi chuyển giữa **Lọc cộng tác** và **Theo nội dung**. Bản chạy nhanh đọc ba tệp đã tạo sẵn, gồm danh mục của backend và một chỉ mục cho mỗi mô hình. Có thể dừng toàn bộ bản chạy nhanh bằng Ctrl+C hoặc lệnh sau từ terminal khác.

```powershell
.\.venv\Scripts\python scripts/serve.py --stop
```

## Thêm ảnh bìa phim

MovieLens cung cấp mã `movieId` và liên kết `tmdbId` trong `data/ml-latest-small/links.csv`. Frontend tra ảnh trong [posters.json](frontend/public/posters.json) theo `movieId`. Giao diện có ảnh TMDB cho một nhóm phim và hiển thị thẻ có tên phim khi thiếu ảnh hoặc ảnh không tải được.

- **Thêm ảnh thủ công.** Đặt ảnh bạn có quyền sử dụng trong `frontend/public/assets/posters/`. Dùng đường dẫn tương đối làm giá trị cho mã phim, ví dụ `"1": "assets/posters/toy-story.webp"`. Ảnh dọc tỷ lệ 2:3 phù hợp với khung thẻ phim.
- **Bổ sung từ TMDB.** Tạo API Read Access Token trong tài khoản TMDB. Đặt token vào biến môi trường `TMDB_READ_TOKEN` của phiên PowerShell rồi chạy các lệnh bên dưới. Script đọc `tmdbId` trong MovieLens và lưu `poster_path` theo `movieId`. Token chỉ dùng khi nhập dữ liệu. Trình duyệt tải ảnh từ CDN TMDB và không cần token. [Movie Details API](https://developer.themoviedb.org/reference/movie-details) · [Cách dựng URL ảnh](https://developer.themoviedb.org/docs/image-basics) · [Điều kiện dùng và ghi nguồn](https://developer.themoviedb.org/docs/faq)

```powershell
# Chỉ chạy fetch_data nếu chưa có data/ml-latest-small/links.csv.
.\.venv\Scripts\python scripts/fetch_data.py
.\.venv\Scripts\python scripts/import_posters.py --limit 100
```

Chạy lại để nhập lô tiếp theo. Script giữ các mục sẵn có, kể cả ảnh thêm thủ công, và ghi `null` cho phim thiếu ảnh trên TMDB. Xóa mục `null` tương ứng nếu muốn thử lấy lại ảnh cho phim đó. Cập nhật `posters.json` và các ảnh cục bộ đi kèm khi xuất bản frontend.

## Kiến trúc và quyền sở hữu dữ liệu

| Thành phần | Thư mục | Trách nhiệm |
| --- | --- | --- |
| Frontend tĩnh | `frontend/public/` | Hiển thị và điều hướng qua HTTP. Điểm kết nối đặt trong `config.js`. |
| Backend FastAPI | `backend/` | Quản lý danh mục, tìm kiếm, gọi API mô hình và ghép thứ hạng với thông tin phim. |
| Lọc cộng tác | `models/collaborative/` | Huấn luyện trên rating, sở hữu chỉ mục, phiên bản và dịch vụ cổng 8011. |
| Theo nội dung | `models/content/` | Huấn luyện trên thể loại và tag, sở hữu chỉ mục, phiên bản và dịch vụ cổng 8012. |

Frontend chỉ gọi backend. Backend chỉ biết địa chỉ dịch vụ và hợp đồng JSON. Mỗi mô-đun mô hình có `train.py`, `api.py`, `model.sqlite3`, hai danh sách phụ thuộc và Dockerfile riêng. Hai mô-đun dùng chung bộ ghi chỉ mục ngoại tuyến trong `models/artifact.py` và bộ đọc HTTP v1 trong `models/runtime.py`. Mỗi image đóng gói bản sao bộ đọc cùng chỉ mục của chính nó.

Danh mục dùng PostgreSQL trong cấu hình Compose và SQLite cho bản chạy nhanh. Khi một dịch vụ mô hình ngừng hoạt động, backend trả HTTP 503 cho yêu cầu đến dịch vụ đó. Người dùng vẫn tìm phim và chọn mô hình còn lại được.

## Dữ liệu và mô hình

MovieLens Latest Small, bản tháng 9/2018, có **9.742 phim, 100.836 lượt đánh giá, 610 người dùng và 3.683 lượt gắn thẻ**. Script tải kiểm tra SHA-256 của tệp ZIP trước khi giải nén. Điều kiện sử dụng và trích dẫn của GroupLens đi cùng các chỉ mục đã huấn luyện. [Nguồn dữ liệu](https://grouplens.org/datasets/movielens/latest/) · [README gốc và điều kiện sử dụng](data/MovieLens-README.txt)

| Mô hình | Cách xếp hạng | Phim có gợi ý | Cặp gợi ý có hướng |
| --- | --- | ---: | ---: |
| Lọc cộng tác | Giữ phim có ít nhất 10 rating, trừ trung bình của từng người trên tập đã lọc, chuẩn hóa véc-tơ phim và lấy 60 ứng viên theo cosine. Giữ cặp có ít nhất 3 người cùng chấm và cosine dương. Nhân cosine với `min(số người chung / 10, 1)`, lấy tối đa 20 phim. | 2.269 | 45.324 |
| Theo nội dung | TF-IDF của thể loại và thẻ cộng đồng. Mỗi thể loại xuất hiện hai lần trong văn bản đặc trưng. Xếp theo cosine dương và dùng ID phim để phân xử khi bằng điểm. | 9.709 | 194.180 |

Điểm tương đồng thuộc khoảng (0, 1], khác với điểm khán giả chấm trên thang 5. Điểm 1 có thể xuất hiện ở mô hình nội dung khi hai phim có cùng véc-tơ đặc trưng, chẳng hạn cùng thể loại và đều thiếu thẻ. Phim có ít rating có thể chưa có kết quả cộng tác. **Waiting to Exhale (1995)**, ID 4, là một ví dụ để thử chuyển mô hình.

### Huấn luyện hoặc cập nhật một mô-đun

```powershell
.\.venv\Scripts\python scripts/fetch_data.py
.\.venv\Scripts\python -m pip install -r models/collaborative/requirements-train.txt
.\.venv\Scripts\python -m models.collaborative.train
```

Nếu đã có ZIP chính thức, dùng `python scripts/fetch_data.py --zip <duong-dan-zip>`. Để train mô hình nội dung, cài `models/content/requirements-train.txt` rồi chạy `python -m models.content.train`. Cả hai lệnh nhận `--data` để chọn thư mục CSV và `--output` để ghi bản thử nghiệm.

Pipeline ghi vào tệp tạm, kiểm tra ràng buộc SQLite, commit, rồi thay thế chỉ mục. API cục bộ mở chỉ mục ở chế độ chỉ đọc theo từng request nên nhận bản mới ở request kế tiếp. Một lần train lỗi giữ được bản đang phục vụ. Endpoint `/v1/metadata` trả phiên bản thuật toán, dấu vân tay của đầu vào và tham số trong chuỗi phiên bản, thời điểm build, độ phủ và số cặp. Khi đổi thuật toán, tăng phiên bản trong lệnh `publish` của mô-đun. Biến `MODEL_ARTIFACT` chọn chỉ mục khác cho riêng tiến trình đó, kể cả khi quay lại bản trước.

Nếu đổi bộ dữ liệu phim, tạo lại danh mục bằng `python -m backend.seed --data data/ml-latest-small` và huấn luyện các mô-đun bị ảnh hưởng. Giữ movie ID nhất quán giữa các bản phát hành.

## API

| Yêu cầu | Kết quả |
| --- | --- |
| `GET /api/catalog` | Tổng số phim, lượt đánh giá, các thể loại và danh sách năm ra mắt giảm dần |
| `GET /api/movies?q=Toy&genre=Animation&genre=Comedy&year=1995&limit=8&offset=0` | Lặp tham số `genre` để yêu cầu đồng thời nhiều thể loại. `year` lọc chính xác theo năm. Kết quả gồm danh sách phim và tổng số phim khớp trước phân trang. |
| `GET /api/movies?genre=Animation&genre=Comedy&year_min=1995&year_max=2000&rating_min=3.5&rating_max=4` | Lọc theo khoảng năm và điểm trung bình. Dùng riêng `year` nếu cần đúng một năm. Khoảng đảo ngược trả HTTP 422. |
| `GET /api/movies?sort=rating&votes_min=50` | Lấy phim có ít nhất 50 lượt đánh giá và xếp theo điểm trung bình. Các giá trị sắp xếp gồm `popular` (mặc định), `rating`, `recent` và `title`. |
| `GET /api/movies/1` | Chi tiết một phim |
| `GET /api/models` | Các mô hình có thể chọn |
| `GET /api/movies/1/similar?model=collaborative&limit=5` | Phim nguồn, mô hình, phiên bản và danh sách đã ghép metadata |
| `POST /api/recommendations/favorites?limit=40` | Gửi JSON `{"movie_ids":[1,3114,260]}` để nhận phim gợi ý, điểm xếp hạng, lý do, phiên bản và danh sách mô hình tạm ngừng. Mặc định trả tối đa 40 phim, có thể đặt giới hạn từ 1 đến 100. |
| `GET /health` | Kiểm tra danh mục ở backend hoặc chỉ mục ở dịch vụ mô hình |

Mỗi mô hình cung cấp `GET /v1/movies/{movie_id}/similar?limit=1..20` và `GET /v1/metadata`. Kết quả chứa `model`, `version`, `movie_id`, `items`. Mỗi phần tử có `rank`, `movie_id`, `similarity` và `common_raters` (null với mô hình nội dung). ID phim lạ trả 404, giới hạn ngoài khoảng trả 422, phim đã biết nhưng thiếu bằng chứng trả 200 với danh sách rỗng.

Mỗi mô hình cũng nhận `POST /v1/recommendations/favorites` với cùng cấu trúc JSON, tối đa 10.000 mã phim. Mô hình bỏ mã trùng, loại phim đã lưu và cộng `1 / (10 + hạng)` mỗi lần một ứng viên xuất hiện trong 20 phim tương tự của một phim yêu thích. Mô hình giữ mã phim nguồn có thứ hạng tốt nhất trong `source_id`.

Backend cộng điểm của lọc cộng tác và mô hình nội dung với trọng số bằng nhau, xếp giảm dần và dùng mã phim tăng dần khi bằng điểm. Nếu một mô hình tạm ngừng, backend trả gợi ý từ mô hình còn lại và ghi tên mô hình lỗi trong `unavailable`. Nếu cả hai cùng gặp lỗi, API trả HTTP 503.

Tài liệu tương tác của từng dịch vụ có thể dùng để gọi thử trực tiếp. [Backend](http://127.0.0.1:8000/docs) · [Lọc cộng tác](http://127.0.0.1:8011/docs) · [Theo nội dung](http://127.0.0.1:8012/docs)

## Chạy và triển khai độc lập

Các lệnh dưới đây chạy từ thư mục gốc, mỗi lệnh trong một tiến trình riêng. Khi chạy theo cách này, từng dịch vụ có thể dùng môi trường Python riêng và bộ phụ thuộc của chính nó.

```powershell
python -m http.server 5173 --directory frontend/public --bind 127.0.0.1
python -m uvicorn backend.api:app --port 8000
python -m uvicorn models.collaborative.api:app --port 8011
python -m uvicorn models.content.api:app --port 8012
```

Khi tách máy chủ, đặt `MODEL_COLLABORATIVE_URL` và `MODEL_CONTENT_URL` cho backend. Chỉnh `frontend/public/config.js` đến URL backend và đặt `CORS_ORIGINS` ở backend thành các origin giao diện, phân cách bằng dấu phẩy. Đăng ký mô hình mới theo cùng hợp đồng trong `backend/registry.json`, hoặc trỏ `MODEL_REGISTRY` đến tệp cấu hình khác rồi khởi động lại backend. Frontend đọc danh sách mô hình từ API.

### Docker Compose với PostgreSQL

Sao chép `.env.example` sang `.env`, điền `POSTGRES_PASSWORD`, dừng bản chạy nhanh nếu đang dùng các cổng trên, rồi chạy:

```powershell
docker compose up --build -d
```

Compose khởi tạo PostgreSQL và nạp danh mục đã đóng gói bằng tác vụ `catalog-import`. Nginx phục vụ giao diện tại cổng 5173 và chuyển các yêu cầu API đến backend. Mỗi image mô hình chỉ cài phụ thuộc phục vụ HTTP. Sau khi train lại mô hình nội dung, phát hành riêng image của nó bằng:

```powershell
docker compose up -d --build --no-deps content
```

Thay `content` bằng `collaborative`, `backend` hoặc `frontend` để cập nhật thành phần tương ứng. Dừng stack bằng `docker compose down`. PostgreSQL lưu danh mục trong named volume `catalog-data`. Với PostgreSQL có sẵn, đặt `DATABASE_URL` rồi chạy `python -m backend.seed --from-snapshot backend/catalog.sqlite3` để nạp danh mục. Lệnh nạp thay toàn bộ bảng `movies` trong một giao dịch, vì vậy dùng database dành riêng cho MovieMatch.

### Render

Blueprint `render.yaml` khai báo project `HMNC_DA4_MM` và môi trường `Production`. Nhánh `main` cung cấp hai tài nguyên.

- **hmnc-da4-mm-backend** là Web Service Python gói Free ở Singapore. API chính lắng nghe trên `$PORT`. Hai API mô hình chạy trong các tiến trình riêng, đọc chỉ mục đã train và nhận yêu cầu HTTP qua Unix socket nội bộ. Có thể đặt `MODEL_COLLABORATIVE_URL` hoặc `MODEL_CONTENT_URL` để chuyển riêng mô hình đó sang dịch vụ khác. Backend cho phép gọi API GET và POST từ các origin khác.
- **hmnc-da4-mm-frontend** là Static Site xuất bản `frontend/public`. Khi build, Render truyền URL HTTPS thực tế của backend qua `MOVIEMATCH_API_URL`. Frontend cho phép chờ tối đa 90 giây khi Web Service khởi động lại.

Mở Blueprint trong workspace Render của bạn để triển khai, sau đó kiểm tra `/health` ở backend và tìm *Toy Story* từ URL của Static Site. [Mở Blueprint trên Render](https://render.com/deploy?repo=https://github.com/nduong07-xdcode/HMNC_DA4)

## Đánh giá ngoại tuyến

Lấy ngẫu nhiên 122 trong 610 người dùng làm tập kiểm tra (seed 42). Loại toàn bộ rating và tag của họ khỏi dữ liệu train. Với mỗi người, chọn phim được chấm từ 4 sao sớm nhất làm phim nguồn, phân xử các mục cùng thời điểm bằng ID nhỏ nhất. Tập đích gồm các phim khác được chấm từ 4 sao ở thời điểm muộn hơn. Cả 122 người đều có tập đích. Mốc phổ biến lấy top phim theo số lượt đánh giá trong tập train và loại phim nguồn.

| Cách xếp hạng | Người nhận được gợi ý | Hit Rate@20 | Recall@20 |
| --- | ---: | ---: | ---: |
| Độ phổ biến | 100,00% | 89,34% | 11,07% |
| Lọc cộng tác | 95,08% | 71,31% | 5,67% |
| Theo nội dung | 100,00% | 30,33% | 0,95% |

Hit Rate là tỷ lệ người có ít nhất một phim gợi ý trùng tập đích. Recall là phần tập đích tìm được, lấy trung bình theo người, kể cả người không nhận được gợi ý. Mốc phổ biến đạt kết quả cao nhất trong phép thử này. Phép thử đo khả năng tìm lại các phim người dùng thích về sau. Mức giống nhau về nội dung giữa hai phim cần được đánh giá riêng.

```powershell
.\.venv\Scripts\python -m pip install -r models/collaborative/requirements-train.txt -r models/content/requirements-train.txt
.\.venv\Scripts\python -m scripts.evaluate
.\.venv\Scripts\python -m unittest discover -s tests -v
```

Lệnh đánh giá đọc bộ CSV đã giải nén và huấn luyện trong bộ nhớ. Các bài kiểm thử dùng chỉ mục đóng gói để kiểm tra thứ hạng, phim ít dữ liệu, lỗi tham số, khả năng cô lập lỗi dịch vụ và bảo toàn chỉ mục khi train thất bại.
