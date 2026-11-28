const express = require("express");
const router = express.Router();

router.post("/login", (_request, response) => {
    response.status(501).json({ error: "Login is not implemented" });
});

module.exports = router;
