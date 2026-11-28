document.querySelectorAll("form").forEach((form) => {
    form.addEventListener("submit", (event) => {
        event.preventDefault();
        alert("Form submission is not configured yet.");
    });
});
