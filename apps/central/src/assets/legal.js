// Links to the Osthelia site's terms and privacy policy. The API knows them (`/o-id/legal.json`); without them the footer stays hidden.
const footer = document.getElementById("legal");
const links = await fetch("/o-id/legal.json")
  .then((response) => response.json())
  .catch(() => ({}));

if (typeof links.terms === "string" && typeof links.privacy === "string") {
  document.getElementById("terms").href = links.terms;
  document.getElementById("privacy").href = links.privacy;
  footer.hidden = false;
}
