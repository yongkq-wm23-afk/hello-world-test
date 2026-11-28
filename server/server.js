require("dotenv").config();

const path = require("path");
const express = require("express");

const app = express();
const port = process.env.PORT || 3000;

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, "..", "public")));

app.get("/api/health", (_request, response) => {
    response.json({ status: "ok" });
});

app.use("/api/auth", require("./routes/auth"));
app.use("/api/applications", require("./routes/applications"));

app.listen(port, () => {
    console.log(`Server listening on http://localhost:${port}`);
});
