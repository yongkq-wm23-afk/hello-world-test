const express = require("express");
const router = express.Router();

router.get("/", (_request, response) => {
    response.json([]);
});

router.post("/", (request, response) => {
    response.status(201).json({ received: request.body });
});

module.exports = router;
