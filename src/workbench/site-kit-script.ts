/**
 * The site kit's script, put inside the page by save_site. Everything it does comes from what
 * is already on the page (prices, hours, phone, email), so the model has nothing extra to write.
 * Plain old JavaScript, because it runs in visitors' browsers. No backticks or ${ in here.
 */
export const KIT_SCRIPT = String.raw`/* site-kit: forms open an email with the details filled in; today's opening hours stand out */
(function () {
  function all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function make(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; }
  function plain(t) { return t.toLowerCase().replace(/[^a-z0-9\u00c0-\u024f]+/g, " ").trim(); }
  var phone = document.querySelector('a[href^="tel:"], a[href^="sms:"]'), mail = document.querySelector('a[href^="mailto:"]');
  var phoneText = phone && (phone.textContent.match(/\+?[\d(][\d ()-]{6,}\d/) || [phone.getAttribute("href").replace(/^\w+:/, "")])[0];
  var texts = phone && /^sms:/.test(phone.getAttribute("href"));

  // Opening hours: mark today, and find the days they are closed.
  all("[data-day]").forEach(function (row) { if (row.dataset.day.split(" ").indexOf(String(new Date().getDay())) >= 0) row.classList.add("today"); });
  var names = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"], closed = {};
  var day = "(?:sun|mon|tue|wed|thu|fri|sat)[a-z]*|weekends?", list = "(?:" + day + ")(?:\\s*(?:,|&|and|to|-|\u2013|\u2014)+\\s*(?:" + day + "))*";
  function mark(text) {
    var m, last = null, re = new RegExp("(" + day + ")|(\\bto\\b|-|\u2013|\u2014)", "gi"), range = false;
    while ((m = re.exec(text))) {
      if (m[2]) { range = true; continue; }
      if (/^week/i.test(m[1])) { closed[0] = closed[6] = true; last = null; continue; }
      var d = names.findIndex(function (n) { return n.slice(0, 3).toLowerCase() === m[1].slice(0, 3).toLowerCase(); });
      if (range && last !== null) for (var i = last; i !== d; i = (i + 1) % 7) closed[i] = true;
      closed[d] = true; last = d; range = false;
    }
  }
  document.body.innerText.split("\n").forEach(function (line) {
    var after = line.match(new RegExp("\\bclosed (?:on |every |all day )?(" + list + ")\\b(?! (?:mornings?|afternoons?|evenings?|in|from|for|between|\\d))", "i"));
    var before = line.match(new RegExp("(?:^|[\\s,.])(" + list + ")\\s*[:\u2013-]?\\s*closed\\b(?! (?:from|for|between|at|on|\\d))", "i"));
    if (after) mark(after[1]); else if (before) mark(before[1]);
  });
  var closedDays = [1, 2, 3, 4, 5, 6, 0].filter(function (d) { return closed[d]; });
  if (closedDays.length > 6) closedDays = [];
  var closedText = closedDays.map(function (d) { return names[d] + "s"; }).join(", ").replace(/, ([^,]*)$/, " and $1");

  function labelOf(field) {
    var label = field.closest("label") || (field.id && document.querySelector('label[for="' + field.id + '"]'));
    if (!label) return field.name;
    var copy = label.cloneNode(true); all("input, select, textarea, .hint", copy).forEach(function (x) { x.remove(); });
    return copy.textContent.trim().replace(/\s+/g, " ").replace(/[:*]+$/, "");
  }

  all("form[data-email]").forEach(function (form, n) {
    var address = (mail ? decodeURIComponent(mail.getAttribute("href").slice(7).split("?")[0]) : "").trim();
    var to = /@/.test(form.dataset.email) ? form.dataset.email : /@/.test(address) ? address : "";
    if (!form.id) form.id = "form-" + (n + 1);

    // No bookings in the past or on a closed day.
    all('input[type="date"]', form).forEach(function (f) {
      if (/birth|born|dob|last|since/i.test(labelOf(f) + f.name)) return;
      var now = new Date(), two = function (x) { return (x < 10 ? "0" : "") + x; };
      if (!f.min) f.min = now.getFullYear() + "-" + two(now.getMonth() + 1) + "-" + two(now.getDate());
      if (!closedDays.length) return;
      var hint = make("span", "hint", "Closed " + closedText), check = function () {
        var d = f.value ? new Date(f.value + "T12:00").getDay() : -1, shut = closedDays.indexOf(d) >= 0;
        f.setCustomValidity(shut ? "We're closed on " + names[d] + "s. Please choose another day." : "");
        hint.textContent = shut ? "We're closed on " + names[d] + "s. Please choose another day." : "Closed " + closedText;
        hint.classList.toggle("wrong", shut);
      };
      hint.id = form.id + "-closed"; f.setAttribute("aria-describedby", hint.id); hint.setAttribute("role", "status");
      if (!(f.closest("label") || f.parentNode).textContent.match(/closed/i)) f.insertAdjacentElement("afterend", hint);
      f.addEventListener("input", check); f.addEventListener("change", check); check();
    });

    all('input[type="tel"]', form).forEach(function (f) {
      var check = function () { f.setCustomValidity(f.value && f.value.replace(/\D/g, "").length < 7 ? "Please give a full phone number, so we can reach you." : ""); };
      f.addEventListener("input", check); check();
    });

    // A button beside each price that chooses that service in the form.
    var word = /\bbook/i.test(form.textContent + (form.dataset.subject || "")) ? "Book" : "Choose";
    all(".prices li").forEach(function (li) {
      var name = li.querySelector("b, h3"), found = null;
      if (!name || li.querySelector("a, button")) return;
      all("select option", form).forEach(function (o) { var a = plain(o.textContent), b = plain(name.textContent); if (!found && o.value && b && (a.indexOf(b) === 0 || b.indexOf(a) === 0)) found = o; });
      if (!found) return;
      var a = make("a", "pick", word); a.href = "#" + form.id; a.setAttribute("aria-label", word + " " + name.textContent.trim());
      a.addEventListener("click", function () {
        found.parentNode.closest("select").value = found.value;
        var next = all("input, select, textarea", form).filter(function (f) { return !f.value; })[0];
        if (next) setTimeout(function () { next.focus({ preventScroll: true }); }, 400);
      });
      li.classList.add("has-pick"); li.appendChild(a);
    });

    function contact(p) {
      var links = [];
      if (phone) { var c = make("a", "", phoneText); c.href = phone.getAttribute("href"); links.push([texts ? "text " : "call ", c]); }
      if (address && /@/.test(address)) { var m = make("a", "", address); m.href = "mailto:" + address; links.push(["email ", m]); }
      links.forEach(function (l, i) { p.append(i ? " or " : "", l[0], l[1]); });
      if (!links.length) p.append("get in touch another way");
      p.append(".");
    }
    var note = make("p", "note", to ? "This opens your email app with the details filled in, addressed to " + to + ". Nothing is sent until you press send there." : "This form isn't connected yet. Please ");
    if (!to) contact(note);
    form.append(note);
    var done = make("div", "ready"); done.setAttribute("role", "status"); form.append(done);

    // Caught before any other script on the page, so nothing else can claim it was sent.
    document.addEventListener("submit", function (e) {
      if (e.target !== form) return;
      e.preventDefault(); e.stopImmediatePropagation();
      var lines = [], details = make("dl");
      all("input, select, textarea", form).forEach(function (f) {
        if (((f.type === "radio" || f.type === "checkbox") && !f.checked) || f.type === "hidden" || f.type === "submit" || !f.value.trim()) return;
        var value = f.type === "date" ? new Date(f.value + "T12:00").toLocaleDateString(/-/.test(document.documentElement.lang) ? document.documentElement.lang : undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" }) : f.tagName === "SELECT" ? f.selectedOptions[0].textContent.trim() : f.value.trim();
        lines.push(labelOf(f) + ": " + value);
        var row = make("div"); row.append(make("dt", "", labelOf(f)), make("dd", "", value)); details.append(row);
      });
      var help = make("p"); done.textContent = "";
      if (to) {
        done.append(make("p", "ready-title", "Now press send in your email app"));
        help.append("Nothing has been sent yet. If no email opened, please "); contact(help);
      } else {
        done.append(make("p", "ready-title", "This form isn't connected yet"));
        help.append("Nothing has been sent. To pass on these details, please "); contact(help);
      }
      done.append(details, help); note.hidden = true;
      if (to) location.href = "mailto:" + to + "?subject=" + encodeURIComponent(form.dataset.subject || "Message from the website") + "&body=" + encodeURIComponent(lines.join("\r\n"));
    }, true);
  });

  // On a phone, keep the ways to get in touch in reach once the first screen has gone.
  var action = document.querySelector('main a.btn[href^="#"]'), form = document.querySelector("form");
  if (action && (action.getAttribute("href").length < 2 || !document.querySelector(action.getAttribute("href")))) action = null;
  if ((phone || action) && document.querySelector(".hero")) {
    var bar = make("div", "reach");
    if (phone) { var call = make("a", "btn" + (action ? " quiet" : ""), texts ? "Text us" : "Call"); call.href = phone.getAttribute("href"); call.setAttribute("aria-label", (texts ? "Text " : "Call ") + phoneText); bar.append(call); }
    if (action) { var go = make("a", "btn", action.textContent.trim()); go.href = action.getAttribute("href"); bar.append(go); }
    document.body.append(bar);
    var place = function () {
      var hero = document.querySelector(".hero .actions") || document.querySelector(".hero"), box = form && form.getBoundingClientRect();
      bar.classList.toggle("on", hero.getBoundingClientRect().bottom < 0 && !(box && box.top < innerHeight * 0.8 && box.bottom > 0));
    };
    addEventListener("scroll", place, { passive: true }); addEventListener("resize", place); place();
  }
})();`;
