# RankRush — Gamified Student Registry

[Try the demo](https://rankrush-student.onrender.com/?demo) · [Open the registry](https://rankrush-student.onrender.com/)

RankRush is a student registry built with **FastAPI, PostgreSQL and vanilla JavaScript**. Manage student records, compare marks and see how the class standings change after each edit.

![RankRush in dark mode showing the top three students on a pixel-art podium and their scores on the leaderboard](docs/rankrush-dark.png)

<details>
<summary>View the same class in light mode</summary>

![RankRush leaderboard in light mode](docs/rankrush.png)

</details>

## Try a change in the demo

1. Open the [sample class](https://rankrush-student.onrender.com/?demo) and select **Rahul Verma** in second place.
2. Choose **Edit**, change his marks from **95** to **100** and save. Rahul takes first place and the crown moves with him.
3. Open **Head to head** to see his two-point lead over Priya Sharma. Reload the demo to restore the original scores.

## Explore the class

- Select a course to recalculate its podium, average and rankings. Tied scores share a rank.
- Find a student by name or ID. Searching keeps their rank within the selected class.
- Open a student from the podium or leaderboard to view, edit or delete their record.
- Switch between light and dark mode in the header. The browser remembers your choice, and the pixel background animates in both themes unless you prefer reduced motion.

**Demo mode** uses fictional students in browser memory. Reload to undo changes. The live registry writes to PostgreSQL through FastAPI. This learning project has no authentication, so use fictional records only.

## Run the demo locally

From the project root, serve the static frontend with Python.

```sh
python -m http.server 5500 --directory Frontend
```

Open [the local demo](http://localhost:5500/?demo). No database or frontend build step is required.

## Connect a local API

Use Python 3.12 or newer and a PostgreSQL database. In a second terminal, create a virtual environment and install the dependencies.

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
```

Create a local `.env` in the project root and replace the placeholders with your own database settings. Keep this file private.

```dotenv
DATABASE_URL=postgresql+psycopg://USER:PASSWORD@localhost:5432/DATABASE
```

Start the API with `python -m uvicorn main:app --reload`. Open [the local registry](http://localhost:5500/), select the connection indicator in the header and enter `http://127.0.0.1:8000`. The frontend defaults to the hosted API until you change it.

## How it works

Start in [Frontend/app.js](Frontend/app.js) and follow a score from the API to the screen.

| Function | What it does |
| --- | --- |
| `refresh()` | Loads up to 100 students per request until the whole class is available. |
| `rankStudents()` | Filters by course and sorts marks from highest to lowest. Scores of 95, 95 and 90 get ranks 1, 1 and 3. |
| `renderArena()` | Updates the class average and podium, then calls `renderList()`. |
| `renderList()` | Searches, sorts and paginates a copy of the rankings so the podium stays in place. |
| `saveStudent()` | Validates the form, sends a new record or just the changed fields, then refreshes the class. |

In demo mode, `request()` uses in-memory records. In live mode, it calls [FastAPI](main.py), which validates requests with Pydantic and stores records in PostgreSQL through SQLAlchemy.

## API endpoints

| Method | Route                         | Action                                               |
| ------ | ----------------------------- | ---------------------------------------------------- |
| GET    | `/students`                   | List students with pagination, filtering and sorting |
| GET    | `/student/{student_id}`       | Open one record                                      |
| POST   | `/CreateStudent`              | Register a student                                   |
| PUT    | `/UpdateStudent/{student_id}` | Save changed fields                                  |
| DELETE | `/DeleteStudent/{student_id}` | Delete a record                                      |

Explore the endpoints in [local Swagger UI](http://127.0.0.1:8000/docs).

## Checking the hosted API

The first request after an idle period can take about a minute. The registry retries reads while the hosted API wakes up. It sends each create, update or delete request only once.

- [API status](https://fastapi-and-postgresql-uecm.onrender.com/) checks whether FastAPI is running.
- [Database health](https://fastapi-and-postgresql-uecm.onrender.com/health) checks access to the student table without returning any records. A temporary connection failure returns HTTP 503 with a `Retry-After` header.
