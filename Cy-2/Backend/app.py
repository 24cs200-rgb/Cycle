
from flask import Flask, request, jsonify, session, send_from_directory
from flask_cors import CORS
from werkzeug.security import generate_password_hash, check_password_hash
from database import get_db_connection
from datetime import date
from decimal import Decimal
import os

# ==========================================
# APPLICATION CONFIGURATION
# ==========================================

app = Flask(__name__)

FRONTEND = os.path.abspath("../Frontend")

app.secret_key = os.environ.get(
    "CYCLETRACK_SECRET_KEY",
    "change-this-to-a-long-random-secret-key"
)

app.config.update(
    SESSION_COOKIE_HTTPONLY=True,
    SESSION_COOKIE_SAMESITE="Lax"
)

CORS(app, supports_credentials=True)


# ==========================================
# HELPER FUNCTIONS
# ==========================================

def logged_in():
    return session.get("user_id") is not None


def login_required():
    if not logged_in():
        return jsonify({"message": "Please login first"}), 401
    return None


def clean_data(value):
    if isinstance(value, Decimal):
        return float(value)
    if isinstance(value, date):
        return value.isoformat()
    return value


def clean_rows(rows):
    return [
        {key: clean_data(value) for key, value in row.items()}
        for row in rows
    ]


# ==========================================
# HOME AND FRONTEND
# ==========================================

@app.route("/")
def home():
    return send_from_directory(FRONTEND, "index.html")


@app.route("/<path:filename>")
def frontend(filename):
    return send_from_directory(FRONTEND, filename)


# ==========================================
# USER REGISTRATION
# ==========================================

@app.route("/api/register", methods=["POST"])
def register():

    data = request.get_json(silent=True) or {}

    name = str(data.get("name", "")).strip()
    email = str(data.get("email", "")).strip().lower()
    password = data.get("password", "")

    if not name or len(name) > 100:
        return jsonify({"message": "Enter a valid name"}), 400

    if not email or len(email) > 100 or "@" not in email:
        return jsonify({"message": "Enter a valid email"}), 400

    if not isinstance(password, str) or len(password) < 6:
        return jsonify({
            "message": "Password must contain at least 6 characters"
        }), 400

    conn = get_db_connection()
    cursor = conn.cursor()

    try:

        hashed_password = generate_password_hash(password)

        cursor.execute("""
            INSERT INTO users (name, email, password)
            VALUES (%s, %s, %s)
        """, (name, email, hashed_password))

        conn.commit()

        return jsonify({
            "message": "Registration successful!"
        }), 201

    except Exception as error:

        conn.rollback()

        if getattr(error, "errno", None) == 1062:
            return jsonify({
                "message": "Email already registered"
            }), 409

        app.logger.exception("Registration failed")

        return jsonify({
            "message": "Registration failed"
        }), 500

    finally:
        cursor.close()
        conn.close()


# ==========================================
# USER LOGIN
# ==========================================

@app.route("/api/login", methods=["POST"])
def login():

    data = request.get_json(silent=True) or {}

    email = str(data.get("email", "")).strip().lower()
    password = data.get("password", "")

    conn = get_db_connection()
    cursor = conn.cursor(dictionary=True)

    try:

        cursor.execute("""
            SELECT id, name, email, password
            FROM users
            WHERE email = %s
        """, (email,))

        user = cursor.fetchone()

        if user and check_password_hash(
            user["password"], password
        ):

            session.clear()
            session["user_id"] = user["id"]

            return jsonify({
                "message": "Login successful",
                "name": user["name"]
            })

        return jsonify({
            "message": "Invalid email or password"
        }), 401

    finally:
        cursor.close()
        conn.close()


# ==========================================
# USER LOGOUT
# ==========================================

@app.route("/api/logout", methods=["POST"])
def logout():

    session.clear()

    return jsonify({
        "message": "Logged out successfully"
    })


# ==========================================
# USER PROFILE
# ==========================================

@app.route("/api/profile", methods=["GET", "PUT"])
def profile():

    auth_error = login_required()

    if auth_error:
        return auth_error

    conn = get_db_connection()
    cursor = conn.cursor(dictionary=True)

    try:

        if request.method == "GET":

            cursor.execute("""
                SELECT id, name, email, age
                FROM users
                WHERE id = %s
            """, (session["user_id"],))

            user = cursor.fetchone()

            if not user:
                return jsonify({"message": "User not found"}), 404

            return jsonify(clean_rows([user])[0])

        data = request.get_json(silent=True) or {}

        name = str(data.get("name", "")).strip()
        age = data.get("age")

        if not name or len(name) > 100:
            return jsonify({"message": "Enter a valid name"}), 400

        if age is not None:
            age = int(age)
            if not 1 <= age <= 120:
                return jsonify({"message": "Invalid age"}), 400

        cursor.execute("""
            UPDATE users
            SET name = %s, age = %s
            WHERE id = %s
        """, (name, age, session["user_id"]))

        conn.commit()

        return jsonify({
            "message": "Profile updated successfully"
        })

    finally:
        cursor.close()
        conn.close()


# ==========================================
# DASHBOARD STATISTICS
# ==========================================

@app.route("/api/dashboard", methods=["GET"])
def dashboard():

    auth_error = login_required()

    if auth_error:
        return auth_error

    conn = get_db_connection()
    cursor = conn.cursor(dictionary=True)

    try:

        cursor.execute("""
            SELECT
                COUNT(*) AS total_rides,
                COALESCE(SUM(distance), 0) AS total_distance,
                COALESCE(SUM(duration), 0) AS total_duration,
                COALESCE(SUM(calories), 0) AS total_calories
            FROM activities
            WHERE user_id = %s
        """, (session["user_id"],))

        result = cursor.fetchone()

        return jsonify(clean_rows([result])[0])

    finally:
        cursor.close()
        conn.close()


# ==========================================
# ADD AND VIEW CYCLING ACTIVITIES
# ==========================================

@app.route("/api/activities", methods=["GET", "POST"])
def activities():

    auth_error = login_required()

    if auth_error:
        return auth_error

    conn = get_db_connection()
    cursor = conn.cursor(dictionary=True)

    uid = session["user_id"]

    try:

        if request.method == "POST":

            data = request.get_json(silent=True) or {}

            try:
                distance = float(data.get("distance", 0))
                duration = int(data.get("duration", 0))
            except (ValueError, TypeError):
                return jsonify({"message": "Invalid activity values"}), 400

            if not 0 < distance <= 10000 or not 0 < duration <= 100000:
                return jsonify({"message": "Invalid distance or duration"}), 400

            calories = int(distance * 30)
            speed = round(distance / (duration / 60), 2)

            cursor.execute("""
                INSERT INTO activities
                (user_id, activity_date, distance, duration,
                 calories, average_speed, notes)
                VALUES (%s, %s, %s, %s, %s, %s, %s)
            """, (
                uid,
                data.get("activity_date") or date.today(),
                distance,
                duration,
                calories,
                speed,
                str(data.get("notes", ""))[:2000]
            ))

            conn.commit()

            return jsonify({
                "message": "Activity added successfully"
            }), 201

        cursor.execute("""
            SELECT *
            FROM activities
            WHERE user_id = %s
            ORDER BY activity_date DESC, id DESC
        """, (uid,))

        return jsonify(clean_rows(cursor.fetchall()))

    finally:
        cursor.close()
        conn.close()


# ==========================================
# EDIT AND DELETE ACTIVITIES
# ==========================================

@app.route("/api/activities/<int:activity_id>",
           methods=["PUT", "DELETE"])
def activity_detail(activity_id):

    auth_error = login_required()

    if auth_error:
        return auth_error

    conn = get_db_connection()
    cursor = conn.cursor(dictionary=True)

    uid = session["user_id"]

    try:

        cursor.execute("""
            SELECT *
            FROM activities
            WHERE id = %s AND user_id = %s
        """, (activity_id, uid))

        item = cursor.fetchone()

        if not item:
            return jsonify({"message": "Activity not found"}), 404

        if request.method == "DELETE":

            cursor.execute("""
                DELETE FROM activities
                WHERE id = %s AND user_id = %s
            """, (activity_id, uid))

            conn.commit()

            return jsonify({
                "message": "Activity deleted successfully"
            })

        data = request.get_json(silent=True) or {}

        try:
            distance = float(data.get("distance", item["distance"]))
            duration = int(data.get("duration", item["duration"]))
        except (ValueError, TypeError):
            return jsonify({"message": "Invalid activity values"}), 400

        if not 0 < distance <= 10000 or not 0 < duration <= 100000:
            return jsonify({"message": "Invalid distance or duration"}), 400

        calories = int(distance * 30)
        speed = round(distance / (duration / 60), 2)

        cursor.execute("""
            UPDATE activities
            SET activity_date = %s,
                distance = %s,
                duration = %s,
                calories = %s,
                average_speed = %s,
                notes = %s
            WHERE id = %s AND user_id = %s
        """, (
            data.get("activity_date") or item["activity_date"],
            distance,
            duration,
            calories,
            speed,
            str(data.get("notes", item["notes"] or ""))[:2000],
            activity_id,
            uid
        ))

        conn.commit()

        return jsonify({
            "message": "Activity updated successfully"
        })

    finally:
        cursor.close()
        conn.close()


# ==========================================
# ADD AND VIEW CYCLING ROUTES
# ==========================================

@app.route("/api/routes", methods=["GET", "POST"])
def cycling_routes():

    auth_error = login_required()

    if auth_error:
        return auth_error

    conn = get_db_connection()
    cursor = conn.cursor(dictionary=True)

    uid = session["user_id"]

    try:

        if request.method == "POST":

            data = request.get_json(silent=True) or {}

            name = str(data.get("route_name", "")).strip()
            start = str(data.get("start_location", "")).strip()
            end = str(data.get("end_location", "")).strip()

            try:
                distance = float(data.get("distance", 0))
            except (ValueError, TypeError):
                return jsonify({"message": "Invalid distance"}), 400

            difficulty = data.get("difficulty", "Easy")

            if not name or not start or not end or not 0 <= distance <= 10000:
                return jsonify({"message": "Enter valid route details"}), 400

            if difficulty not in ["Easy", "Medium", "Hard"]:
                return jsonify({"message": "Invalid difficulty"}), 400

            cursor.execute("""
                INSERT INTO routes
                (user_id, route_name, start_location,
                 end_location, distance, difficulty)
                VALUES (%s, %s, %s, %s, %s, %s)
            """, (
                uid, name[:150], start[:150],
                end[:150], distance, difficulty
            ))

            conn.commit()

            return jsonify({
                "message": "Route saved successfully"
            }), 201

        cursor.execute("""
            SELECT *
            FROM routes
            WHERE user_id = %s
            ORDER BY id DESC
        """, (uid,))

        return jsonify(clean_rows(cursor.fetchall()))

    finally:
        cursor.close()
        conn.close()


# ==========================================
# DELETE CYCLING ROUTE
# ==========================================

@app.route("/api/routes/<int:route_id>", methods=["DELETE"])
def delete_route(route_id):

    auth_error = login_required()

    if auth_error:
        return auth_error

    conn = get_db_connection()
    cursor = conn.cursor()

    try:

        cursor.execute("""
            DELETE FROM routes
            WHERE id = %s AND user_id = %s
        """, (route_id, session["user_id"]))

        deleted = cursor.rowcount

        conn.commit()

        if not deleted:
            return jsonify({"message": "Route not found"}), 404

        return jsonify({
            "message": "Route deleted successfully"
        })

    finally:
        cursor.close()
        conn.close()


# ==========================================
# GPS LIVE TRACKING - SAVE RIDE
# ==========================================

@app.route("/api/gps/save", methods=["POST"])
def save_gps_ride():

    auth_error = login_required()

    if auth_error:
        return auth_error

    data = request.get_json(silent=True) or {}

    try:

        distance = float(data.get("distance", 0))
        duration = int(data.get("duration", 0))
        points = data.get("points", [])

        if not 0 < distance <= 10000:
            return jsonify({"message": "Invalid GPS distance"}), 400

        if not 0 < duration <= 100000:
            return jsonify({"message": "Invalid GPS duration"}), 400

        if not isinstance(points, list) or not 2 <= len(points) <= 5000:
            return jsonify({"message": "Invalid GPS coordinates"}), 400

        coordinates = []

        for point in points:

            lat = float(point["lat"])
            lng = float(point["lng"])

            if not (-90 <= lat <= 90 and -180 <= lng <= 180):
                return jsonify({"message": "Invalid GPS location"}), 400

            coordinates.append((
                session["user_id"],
                lat,
                lng
            ))

        calories = int(distance * 30)
        speed = round(distance / (duration / 60), 2)

        conn = get_db_connection()
        cursor = conn.cursor()

        try:

            cursor.execute("""
                INSERT INTO activities
                (user_id, activity_date, distance, duration,
                 calories, average_speed, notes)
                VALUES (%s, %s, %s, %s, %s, %s, %s)
            """, (
                session["user_id"],
                date.today(),
                distance,
                duration,
                calories,
                speed,
                "Recorded using GPS Live Tracker"
            ))

            activity_id = cursor.lastrowid

            gps_data = [
                (
                    user_id,
                    activity_id,
                    lat,
                    lng
                )
                for user_id, lat, lng in coordinates
            ]

            cursor.executemany("""
                INSERT INTO gps_tracks
                (user_id, activity_id, latitude, longitude)
                VALUES (%s, %s, %s, %s)
            """, gps_data)

            conn.commit()

            return jsonify({
                "message": "GPS ride saved successfully!",
                "activity_id": activity_id,
                "distance": distance,
                "calories": calories
            }), 201

        except Exception:
            conn.rollback()
            raise

        finally:
            cursor.close()
            conn.close()

    except (ValueError, TypeError, KeyError):
        return jsonify({
            "message": "Invalid GPS data received"
        }), 400

    except Exception:
        app.logger.exception("GPS saving failed")
        return jsonify({
            "message": "Unable to save GPS ride"
        }), 500


# ==========================================
# GPS TRACK HISTORY
# ==========================================

@app.route("/api/gps/<int:activity_id>", methods=["GET"])
def get_gps_track(activity_id):

    auth_error = login_required()

    if auth_error:
        return auth_error

    conn = get_db_connection()
    cursor = conn.cursor(dictionary=True)

    try:

        cursor.execute("""
            SELECT latitude, longitude, recorded_at
            FROM gps_tracks
            WHERE activity_id = %s AND user_id = %s
            ORDER BY id ASC
        """, (activity_id, session["user_id"]))

        points = clean_rows(cursor.fetchall())

        return jsonify(points)

    finally:
        cursor.close()
        conn.close()


# ==========================================
# APPLICATION START
# ==========================================

if __name__ == "__main__":

    print("-----------------------------------")
    print("       CYCLETRACK BACKEND")
    print("-----------------------------------")
    print("Database: cycletrack_final")
    print("Server: http://127.0.0.1:5000")
    print("-----------------------------------")

    app.run(
        host="127.0.0.1",
        port=5000,
        debug=False
    )
