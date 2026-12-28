
const API = "/api";

async function api(url, method = "GET", data = null) {
    const options = {
        method,
        credentials: "same-origin",
        headers: {"Content-Type": "application/json"}
    };

    if (data) options.body = JSON.stringify(data);

    const response = await fetch(API + url, options);
    const result = await response.json();

    if (response.status === 401) {
        location.href = "index.html";
        throw new Error("Please login first");
    }

    if (!response.ok) {
        throw new Error(result.message || "Something went wrong");
    }

    return result;
}

function safe(value) {
    return String(value ?? "").replace(/[&<>"']/g, char => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;",
        '"': "&quot;", "'": "&#39;"
    })[char]);
}

function show(id, message) {
    const element = document.getElementById(id);
    if (element) element.textContent = message;
}

// LOGIN
const loginForm = document.getElementById("loginForm");

if (loginForm) {
    loginForm.addEventListener("submit", async event => {
        event.preventDefault();

        try {
            await api("/login", "POST", {
                email: document.getElementById("email").value,
                password: document.getElementById("password").value
            });

            location.href = "dashboard.html";
        } catch (error) {
            show("message", error.message);
        }
    });
}

// REGISTRATION
const registerForm = document.getElementById("registerForm");

if (registerForm) {
    registerForm.addEventListener("submit", async event => {
        event.preventDefault();

        try {
            const result = await api("/register", "POST", {
                name: document.getElementById("name").value,
                email: document.getElementById("email").value,
                password: document.getElementById("password").value
            });

            show("message", result.message + " Please login.");
            registerForm.reset();
        } catch (error) {
            show("message", error.message);
        }
    });
}

// LOGOUT
async function logout() {
    try {
        await api("/logout", "POST");
        location.href = "index.html";
    } catch (error) {
        alert(error.message);
    }
}

// DASHBOARD
async function loadDashboard() {
    try {
        const data = await api("/dashboard");

        document.getElementById("rides").textContent = data.total_rides;
        document.getElementById("distance").textContent =
            Number(data.total_distance).toFixed(2) + " km";
        document.getElementById("duration").textContent =
            data.total_duration + " min";
        document.getElementById("calories").textContent =
            data.total_calories;
    } catch (error) {
        console.error(error);
    }
}

if (document.getElementById("rides")) {
    loadDashboard();
}

// ACTIVITIES
async function loadActivities() {
    try {
        const items = await api("/activities");
        const list = document.getElementById("activityList");

        list.innerHTML = items.length ? items.map(item => `
            <div class="record">
                <strong>${safe(item.activity_date)}</strong><br>
                Distance: ${safe(item.distance)} km |
                Duration: ${safe(item.duration)} min<br>
                Calories: ${safe(item.calories)} |
                Speed: ${safe(item.average_speed)} km/h<br>
                Notes: ${safe(item.notes)}
                <br>
                <button onclick="editActivity(${Number(item.id)})">Edit</button>
                <button class="delete" onclick="deleteActivity(${Number(item.id)})">Delete</button>
            </div>
        `).join("") : "<p>No activities added yet.</p>";
    } catch (error) {
        console.error(error);
    }
}

const activityForm = document.getElementById("activityForm");

function resetActivity() {
    if (!activityForm) return;
    activityForm.reset();
    document.getElementById("activityId").value = "";
    document.getElementById("activityHeading").textContent =
        "Add New Activity";
}

if (activityForm) {
    document.getElementById("activityDate").value =
        new Date().toLocaleDateString("en-CA");

    activityForm.addEventListener("submit", async event => {
        event.preventDefault();

        const id = document.getElementById("activityId").value;

        const data = {
            activity_date: document.getElementById("activityDate").value,
            distance: Number(document.getElementById("activityDistance").value),
            duration: Number(document.getElementById("activityDuration").value),
            notes: document.getElementById("activityNotes").value
        };

        try {
            const result = id
                ? await api("/activities/" + id, "PUT", data)
                : await api("/activities", "POST", data);

            show("activityMessage", result.message);
            resetActivity();
            loadActivities();
        } catch (error) {
            show("activityMessage", error.message);
        }
    });

    loadActivities();
}

async function editActivity(id) {
    try {
        const items = await api("/activities");
        const item = items.find(row => row.id === id);

        if (!item) return alert("Activity not found");

        document.getElementById("activityId").value = item.id;
        document.getElementById("activityDate").value =
            String(item.activity_date).substring(0, 10);
        document.getElementById("activityDistance").value = item.distance;
        document.getElementById("activityDuration").value = item.duration;
        document.getElementById("activityNotes").value = item.notes || "";
        document.getElementById("activityHeading").textContent =
            "Edit Activity";

        window.scrollTo({top: 0, behavior: "smooth"});
    } catch (error) {
        alert(error.message);
    }
}

async function deleteActivity(id) {
    if (!confirm("Delete this cycling activity?")) return;

    try {
        const result = await api("/activities/" + id, "DELETE");
        show("activityMessage", result.message);
        loadActivities();
    } catch (error) {
        show("activityMessage", error.message);
    }
}

// ROUTES
async function loadRoutes() {
    try {
        const items = await api("/routes");
        const list = document.getElementById("routeList");

        list.innerHTML = items.length ? items.map(item => `
            <div class="record">
                <strong>${safe(item.route_name)}</strong><br>
                From: ${safe(item.start_location)}<br>
                To: ${safe(item.end_location)}<br>
                Distance: ${safe(item.distance)} km<br>
                Difficulty: ${safe(item.difficulty)}<br>
                <button class="delete"
                    onclick="deleteRoute(${Number(item.id)})">Delete</button>
            </div>
        `).join("") : "<p>No saved routes yet.</p>";
    } catch (error) {
        console.error(error);
    }
}

const routeForm = document.getElementById("routeForm");

if (routeForm) {
    routeForm.addEventListener("submit", async event => {
        event.preventDefault();

        try {
            const result = await api("/routes", "POST", {
                route_name: document.getElementById("routeName").value,
                start_location: document.getElementById("startLocation").value,
                end_location: document.getElementById("endLocation").value,
                distance: Number(document.getElementById("routeDistance").value),
                difficulty: document.getElementById("difficulty").value
            });

            show("routeMessage", result.message);
            routeForm.reset();
            loadRoutes();
        } catch (error) {
            show("routeMessage", error.message);
        }
    });

    loadRoutes();
}

async function deleteRoute(id) {
    if (!confirm("Delete this route?")) return;

    try {
        const result = await api("/routes/" + id, "DELETE");
        show("routeMessage", result.message);
        loadRoutes();
    } catch (error) {
        show("routeMessage", error.message);
    }
}

// REPORTS
async function loadReports() {
    try {
        const items = await api("/activities");
        const now = new Date();
        const startWeek = new Date(now);
        startWeek.setDate(now.getDate() - 6);
        startWeek.setHours(0, 0, 0, 0);

        const month = now.getMonth();
        const year = now.getFullYear();

        const weekly = items
            .filter(item => new Date(item.activity_date) >= startWeek &&
                            new Date(item.activity_date) <= now)
            .reduce((sum, item) => sum + Number(item.distance), 0);

        const monthly = items
            .filter(item => {
                const d = new Date(item.activity_date);
                return d.getMonth() === month && d.getFullYear() === year;
            })
            .reduce((sum, item) => sum + Number(item.distance), 0);

        const calories = items.reduce(
            (sum, item) => sum + Number(item.calories), 0
        );

        document.getElementById("weeklyDistance").textContent =
            weekly.toFixed(2) + " km";
        document.getElementById("monthlyDistance").textContent =
            monthly.toFixed(2) + " km";
        document.getElementById("reportCalories").textContent = calories;

        document.getElementById("reportList").innerHTML =
            items.length ? items.map(item => `
                <div class="record">
                    ${safe(item.activity_date)} —
                    ${safe(item.distance)} km,
                    ${safe(item.duration)} minutes
                </div>
            `).join("") : "<p>No report data available.</p>";
    } catch (error) {
        console.error(error);
    }
}

if (document.getElementById("weeklyDistance")) {
    loadReports();
}

// PROFILE
async function loadProfile() {
    try {
        const user = await api("/profile");

        document.getElementById("profileName").value = user.name;
        document.getElementById("profileEmail").value = user.email;
        document.getElementById("profileAge").value = user.age || "";
    } catch (error) {
        console.error(error);
    }
}

const profileForm = document.getElementById("profileForm");

if (profileForm) {
    loadProfile();

    profileForm.addEventListener("submit", async event => {
        event.preventDefault();

        try {
            const result = await api("/profile", "PUT", {
                name: document.getElementById("profileName").value,
                age: document.getElementById("profileAge").value || null
            });

            show("profileMessage", result.message);
        } catch (error) {
            show("profileMessage", error.message);
        }
    });
}
