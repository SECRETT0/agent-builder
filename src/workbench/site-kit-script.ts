/**
 * The site kit's script, put inside the page by save_site. Everything it does comes from what
 * is already on the page (prices, hours, phone, email), so the model has nothing extra to write.
 * Plain old JavaScript, because it runs in visitors' browsers. No backticks or ${ in here.
 */
export const KIT_SCRIPT = String.raw`/* site-kit: forms open an email with the details filled in; today's opening hours stand out */
(function () {
  if (window.siteKit) return; window.siteKit = true;
  function all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function make(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; }
  function plain(t) { return t.toLowerCase().replace(/[^a-z0-9\u00c0-\u024f]+/g, " ").trim(); }
  var phone = document.querySelector('a[href^="tel:"], a[href^="sms:"]'), mail = document.querySelector('a[href^="mailto:"]');
  var phoneText = phone && (phone.textContent.match(/\+?[\d(][\d ()-]{6,}\d/) || [phone.getAttribute("href").replace(/^\w+:/, "")])[0];
  var texts = phone && /^sms:/.test(phone.getAttribute("href"));

  // A menu button on phones when there are too many links for one row.
  var top = document.querySelector("header.top"), nav = top && top.querySelector("nav");
  if (nav && nav.querySelectorAll("a").length > 3 && !top.querySelector("button")) {
    var menu = make("button", "menu", "Menu"); menu.type = "button"; if (!nav.id) nav.id = "site-menu";
    var open = function (on) { top.classList.toggle("open", on); menu.setAttribute("aria-expanded", String(on)); menu.textContent = on ? "Close" : "Menu"; };
    menu.setAttribute("aria-controls", nav.id); nav.parentNode.insertBefore(menu, nav); top.classList.add("has-menu"); open(false);
    menu.addEventListener("click", function () { open(!top.classList.contains("open")); });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && top.classList.contains("open")) { open(false); menu.focus(); } });
    nav.addEventListener("click", function (e) { if (e.target.closest("a")) open(false); });
  }

  // "£145 a night": the price large, the unit small.
  all(".prices strong").forEach(function (e) { var m = !e.children.length && e.textContent.trim().match(/^([\u00a3$\u20ac]\s?[\d,.]+)\s*((?:a|per|each|\/).{1,24})$/); if (m) { e.textContent = m[1] + " "; e.append(make("small", "", m[2])); } else if (e.textContent.trim().length > 14) e.classList.add("words"); });

  // Filters: <form data-filter="#list"> compares each field with data-<field name> on the items.
  all("form[data-filter]").forEach(function (form) {
    var box = document.querySelector(form.dataset.filter); if (!box) return;
    // A list of numbers with gaps ("2, 4") gets the ones between, and 1.
    all("select[name]", form).forEach(function (s) {
      var had = all("option", s).filter(function (o) { return /^\d+$/.test(o.value.trim()); }), most = Math.max.apply(null, had.map(function (o) { return +o.value; }));
      if (had.length < 1 || most > 12) return;
      for (var i = 1; i <= most; i++) { var there = had.filter(function (o) { return +o.value >= i; })[0]; if (+there.value !== i) { var o = make("option", "", String(i)); o.value = String(i); s.insertBefore(o, there); } }
    });
    var fields = all("input[name], select[name]", form), items = all("*", box).filter(function (e) { return fields.some(function (f) { return e.hasAttribute("data-" + f.name); }); });
    var found = make("p", "found"); found.setAttribute("role", "status"); form.append(found);
    var apply = function () {
      var n = 0;
      items.forEach(function (item) {
        var ok = fields.every(function (f) {
          if ((f.type === "checkbox" || f.type === "radio") && !f.checked) return true;
          var want = f.type === "checkbox" ? "yes" : f.value.trim().toLowerCase(), has = (item.getAttribute("data-" + f.name) || "").toLowerCase();
          if (!want || want === "any" || want === "all" || (want === "no" && f.tagName === "SELECT")) return true;
          if (f.type === "checkbox" && has === "" && item.hasAttribute("data-" + f.name)) return true;
          if (/^\d/.test(want) && /^\d+(\.\d+)?$/.test(has)) return parseFloat(has) >= parseFloat(want);
          return has.split(/[\s,]+/).indexOf(want) >= 0 || has === want;
        });
        item.hidden = !ok; if (ok) n++;
      });
      found.textContent = n ? "Showing " + n + " of " + items.length : "Nothing fits all of that. Try changing one of your choices.";
    };
    form.addEventListener("submit", function (e) { e.preventDefault(); }); form.addEventListener("input", apply); form.addEventListener("change", apply); form.addEventListener("reset", function () { setTimeout(apply); }); apply();
  });

  // Whole months they are closed: "Closed throughout January", "closed from November to February".
  var months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"], shutMonths = {};
  var month = "(?:" + months.join("|") + ")", monthList = month + "(?:\\s*(?:,|&|and|to|until|-|\u2013|\u2014)+\\s*" + month + ")*";
  function markMonths(text) {
    var m, last = null, range = false, re = new RegExp("(" + month + ")|(\\bto\\b|\\buntil\\b|-|\u2013|\u2014)", "gi");
    while ((m = re.exec(text))) {
      if (m[2]) { range = true; continue; }
      var k = months.findIndex(function (n) { return n.toLowerCase() === m[1].toLowerCase(); });
      if (range && last !== null) for (var i = last; i !== k; i = (i + 1) % 12) shutMonths[i] = true;
      shutMonths[k] = true; last = k; range = false;
    }
  }
  // "No classes in August"
  document.body.innerText.replace(new RegExp("\\bno (?:\\w+ ){1,2}(?:in|during|throughout) (" + monthList + ")\\b(?!\\s*\\d)", "gi"), function (_, m) { markMonths(m); });
  all("[data-closed]").forEach(function (e) { markMonths(e.dataset.closed); });
  document.body.innerText.split("\n").forEach(function (line) {
    var m = line.match(new RegExp("\\bclosed\\s+(?:(?:throughout|through|during|in|for|all|every|the|whole|month|of|each|from)\\s+){0,4}(" + monthList + ")\\b(?!\\s*\\d)", "i")) || line.match(new RegExp("(?:^|[.,]\\s*)(" + monthList + ")\\s*[:\u2013-]\\s*closed\\b", "i"));
    if (m) markMonths(m[1]);
  });
  // "October to March" rather than six names.
  function shutWords() { return months.map(function (_, i) {
    if (!shutMonths[i] || shutMonths[(i + 11) % 12]) return "";
    var n = 1; while (n < 12 && shutMonths[(i + n) % 12]) n++;
    var end = months[(i + n - 1) % 12]; return n > 2 ? months[i] + " to " + end : n === 2 ? months[i] + " and " + end : months[i];
  }).filter(Boolean).join(", "); }
  var shutText = shutWords();
  if (Object.keys(shutMonths).length > 11) { shutMonths = {}; shutText = ""; }
  function noon(v) { return new Date(v + "T12:00"); }
  function iso(d) { return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); }
  function plus(v, n) { var d = noon(v); d.setDate(d.getDate() + n); return iso(d); }
  function money(t) { var m = /([\u00a3$\u20ac])\s?(\d[\d,]*(?:\.\d\d)?)/.exec(t || ""); return m && { sign: m[1], n: parseFloat(m[2].replace(/,/g, "")) }; }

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

  // Staying overnight: two dates, a place to sleep with a price a night, and extras.
  function stayOf(form) {
    var dates = all('input[type="date"]', form), pick = function (re) { return dates.filter(function (f) { return re.test(f.name + " " + f.id + " " + labelOf(f)); })[0]; };
    if (dates.length < 2) return null;
    var from = pick(/arriv|check.?in|start|from|first/i) || dates[0], to = pick(/leav|depart|check.?out|until|end|last/i) || dates[1];
    return from === to ? null : { from: from, to: to };
  }
  var numbers = ["zero", "one", "two", "three", "four", "five", "six", "seven"];
  function minNights(form) {
    var said = document.body.innerText.match(/(?:minimum|at least)(?: stay)?(?: is| of|:)?\s+(\w+)[ -]nights?|\b(\w+)[ -]nights?(?: stay)? minimum/i), word = said && (said[1] || said[2]).toLowerCase();
    return parseInt(form.dataset.minNights, 10) || (word && (parseInt(word, 10) || numbers.indexOf(word))) || 1;
  }
  function planStay(form, stay) {
    var least = Math.max(1, minNights(form)), today = iso(new Date());
    var place = all("select", form).filter(function (s) { return all("option", s).some(function (o) { return o.dataset.price || money(o.textContent); }); })[0];
    var people = all("input, select", form).filter(function (f) { return f.type !== "checkbox" && f.type !== "radio" && f !== place && /guest|people|adult|child|party|how many|sleeping/i.test(f.name + " " + labelOf(f)); });
    var sum = make("div", "sum"), last = form.querySelector('.btn, button[type="submit"], button:not([type])'); sum.setAttribute("role", "status");
    if (last && last.parentNode === form) form.insertBefore(sum, last); else form.append(sum);
    var name = function (o) { return o.dataset.name || o.textContent.split(/[,:(\u2013\u2014]|\s-\s/)[0].trim(); };
    stay.from.min = today; stay.to.min = plus(today, least);
    var rules = "Minimum " + least + " night" + (least > 1 ? "s" : "") + (shutText ? ". Closed in " + shutText : "") + ".";
    // Not everyone has to join in: a number beside each extra that is priced per person.
    var perOf = function (f, text) { return f.dataset.per || (/(?:per|a|each) night/i.test(text) ? "night" : /(?:per|a|each) (?:person|guest)|\bpp\b|\beach\b/i.test(text) ? "person" : "stay"); };
    all('input[type="checkbox"]', form).forEach(function (f) {
      var text = labelOf(f), box = f.closest("label"); if (!box || !people.length || !(f.dataset.price || money(text)) || !/person|guest/.test(perOf(f, text))) return;
      var row = make("label", "also full", "How many for the " + text.split(/[,:(\u00a3$\u20ac]/)[0].trim().toLowerCase() + "?"), s = make("select"); s.name = f.name + "-places"; row.append(s); row.hidden = true; s.disabled = true;
      box.insertAdjacentElement("afterend", row); f.places = s;
      ["input", "change"].forEach(function (e) { s.addEventListener(e, function () { f.chosen = parseInt(s.value, 10); }); });
    });
    form.planTotal = "";
    function update() {
      var a = stay.from.value, b = stay.to.value, o = place && place.value ? place.selectedOptions[0] : null, wrong = null, field = null;
      var fail = function (f, text) { if (!wrong) { wrong = text; field = f; } };
      [stay.from, stay.to].concat(people, place ? [place] : [], all('input[type="checkbox"]', form)).forEach(function (f) { f.setCustomValidity(""); });
      if (a) stay.to.min = plus(a < today ? today : a, least);
      var nights = a && b ? Math.round((noon(b) - noon(a)) / 864e5) : 0;
      if (a && a < today) fail(stay.from, "That arrival date has passed. Please choose a later one.");
      if (a && shutMonths[noon(a).getMonth()]) fail(stay.from, "We're closed in " + months[noon(a).getMonth()] + ". Please choose other dates.");
      if (a && b && nights < 1) fail(stay.to, "Please choose a day to leave that is after you arrive.");
      if (a && b && nights > 0) {
        for (var i = 0; i <= nights && i < 400; i++) { var m = noon(plus(a, i)).getMonth(); if (shutMonths[m]) { fail(stay.to, "Your stay runs into " + months[m] + ", when we're closed. Please leave before then."); break; } }
        if (nights < least) fail(stay.to, "The shortest stay is " + least + " nights. Please choose a later day to leave.");
        if (nights > 60) fail(stay.to, "That is " + nights + " nights. Please get in touch about long stays.");
      }
      var guests = people.reduce(function (s, f) { return s + (parseInt(f.value, 10) || 0); }, 0);
      var said = o && (o.dataset.sleeps || (o.textContent.match(/(?:sleeps|up to|for|max\w*)\s+(\d+)/i) || [])[1]), room = parseInt(said, 10);
      if (o && room && guests > room) fail(people[0], name(o) + " sleeps " + room + ". Please choose fewer guests" + (all("option", place).some(function (x) { return parseInt(x.dataset.sleeps || (x.textContent.match(/(?:sleeps|up to|for)\s+(\d+)/i) || [])[1], 10) >= guests; }) ? " or somewhere bigger." : "."));
      var each = o && (o.dataset.price ? { sign: (money(document.body.innerText) || { sign: "" }).sign, n: parseFloat(o.dataset.price) } : money(o.textContent)), lines = [], total = 0;
      var cash = function (n) { return each.sign + (n % 1 ? n.toFixed(2) : String(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ","); };
      if (each && nights > 0) { total = each.n * nights; lines.push([name(o) + ", " + nights + " night" + (nights > 1 ? "s" : "") + " at " + cash(each.n), total]); }
      all('input[type="checkbox"]', form).forEach(function (f) {
        if (!f.checked) return;
        var text = labelOf(f), only = f.dataset.only || (/\bonly\b/i.test(text) && place ? all("option", place).filter(function (x) { return x.value && text.toLowerCase().indexOf(name(x).toLowerCase()) >= 0; }).map(name).join(", ") : "");
        if (only && o && only.toLowerCase().indexOf(name(o).toLowerCase()) < 0) fail(f, text.split(/[,:(]/)[0].trim() + ": only in " + only + ". Please untick it or change your choice.");
        var p = f.dataset.price ? { n: parseFloat(f.dataset.price) } : money(text); if (!p || !each) return;
        var per = perOf(f, text), going = f.places && f.chosen ? Math.min(f.chosen, guests) : guests;
        if (per === "person" && !guests) return lines.push([text.split(/[,:(]/)[0].trim() + ": add the number of guests", null]);
        var cost = p.n * (per === "night" ? Math.max(nights, 1) : /person|guest/.test(per) ? going : 1);
        total += cost; lines.push([text.split(/[,:(]/)[0].trim() + (/person|guest/.test(per) ? ", " + going + " at " + cash(p.n) : ""), cost]);
      });
      all('input[type="checkbox"]', form).forEach(function (f) {
        if (!f.places) return;
        var on = f.checked && guests > 1; f.places.parentNode.hidden = !on; f.places.disabled = !on;
        if (f.places.length !== guests) { f.places.textContent = ""; for (var i = 1; i <= Math.min(guests, 30); i++) f.places.append(make("option", "", String(i))); }
        f.places.value = String(f.chosen ? Math.min(f.chosen, guests) : guests);
      });
      sum.textContent = ""; form.planTotal = "";
      if (wrong) { (field || stay.from).setCustomValidity(wrong); sum.append(make("p", "wrong", wrong)); return; }
      if (!each || nights < 1) { sum.append(make("p", "", "Choose " + (place && !o ? "where to stay and " : "") + "your dates to see the price. " + rules)); return; }
      lines.forEach(function (l) { var row = make("div"); row.append(make("span", "", l[0]), make("span", "", l[1] === null ? "" : cash(l[1]))); sum.append(row); });
      var row = make("div", "total"); row.append(make("span", "", "Total"), make("span", "", cash(total))); sum.append(row);
      form.planTotal = cash(total) + " for " + nights + " night" + (nights > 1 ? "s" : "");
    }
    form.addEventListener("input", update); form.addEventListener("change", update); update();
  }

  // Classes on fixed days: the next real dates for "Beginners, Mondays 7pm", so nobody has to work them out.
  function chooseDate(form) {
    var typed = all('input[type="date"]', form); if (typed.length > 1 || (!typed.length && all("label", form).some(function (l) { return /\bdate\b/i.test(labelText(l)); }))) return;
    var full = new RegExp("\\b(sun|mon|tue|wed|thu|fri|sat)(?:s|day|days|sday|sdays|nesday|nesdays|rs|rsday|rsdays|urday|urdays)?\\b", "gi");
    // The days stand in the option itself, or beside that name in the price list.
    var said = function (o) {
      if (o.textContent.match(full)) return o.textContent;
      var a = plain(o.textContent), li = all(".prices li").filter(function (l) { var b = l.querySelector("b, h3"), n = b && plain(b.textContent); return n && (a.indexOf(n) === 0 || n.indexOf(a) === 0); })[0];
      return li && li.querySelector("span") ? li.querySelector("span").textContent : "";
    };
    var daysOf = function (o) { return (said(o).match(full) || []).map(function (w) { return names.findIndex(function (n) { return n.slice(0, 3).toLowerCase() === w.slice(0, 3).toLowerCase(); }); }); };
    var pick = all("select", form).filter(function (s) { var real = all("option", s).filter(function (o) { return o.value && !o.disabled; }); return real.length && real.every(function (o) { return daysOf(o).length; }); })[0];
    if (!pick) return;
    var label = make("label", "", "Which date?"), s = make("select"), old = typed[0]; s.name = "date"; s.required = true; label.append(s);
    if (old) { if (old.name) s.name = old.name; s.required = old.required; (old.closest("label") || old).remove(); }
    pick.closest("label").insertAdjacentElement("afterend", label);
    var fill = function () {
      var o = pick.value && pick.selectedOptions[0], days = o ? daysOf(o) : [], d = new Date(); s.textContent = "";
      var first = make("option", "", o ? "Choose a date" : "Choose a day first"); first.value = ""; s.append(first); s.disabled = !o;
      for (var i = 0; o && i < 370 && s.length < 7; i++) {
        d.setDate(d.getDate() + 1); if (days.indexOf(d.getDay()) < 0 || shutMonths[d.getMonth()]) continue;
        s.append(make("option", "", names[d.getDay()] + " " + d.getDate() + " " + months[d.getMonth()]));
      }
    };
    pick.addEventListener("change", fill); fill();
  }
  function labelText(l) { var c = l.cloneNode(true); all("input, select, textarea", c).forEach(function (x) { x.remove(); }); return c.textContent; }

  // <form data-each="£35">: a running total for the number of people coming.
  function countPlaces(form) {
    var each = form.dataset.each && (money(form.dataset.each) || { sign: (money(document.body.innerText) || { sign: "" }).sign, n: parseFloat(form.dataset.each) });
    var people = all("input, select", form).filter(function (f) { return !/^(checkbox|radio|tel|date)$/.test(f.type) && /how many|people|guest|places|tickets|seats|number coming/i.test(f.name + " " + labelOf(f)); })[0];
    if (!each || !each.n || !people) return;
    var sum = make("div", "sum"), last = form.querySelector('.btn, button[type="submit"], button:not([type])'); sum.setAttribute("role", "status"); sum.hidden = true;
    if (last && last.parentNode === form) form.insertBefore(sum, last); else form.append(sum);
    var cash = function (n) { return each.sign + (n % 1 ? n.toFixed(2) : String(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ","); };
    var show = function () {
      var n = parseInt(people.value, 10) || 0, row = make("div", "total"); sum.textContent = ""; sum.hidden = n < 1; form.planTotal = n > 0 ? cash(n * each.n) : "";
      row.append(make("span", "", n + " at " + cash(each.n)), make("span", "", cash(n * each.n))); sum.append(row);
    };
    ["input", "change"].forEach(function (e) { people.addEventListener(e, show); }); show();
  }

  all("form[data-email]:not([data-filter])").forEach(function (form, n) {
    var address = (mail ? decodeURIComponent(mail.getAttribute("href").slice(7).split("?")[0]) : "").trim();
    var to = /@/.test(form.dataset.email) ? form.dataset.email : /@/.test(address) ? address : "";
    if (!form.id) form.id = "form-" + (n + 1);

    var stay = stayOf(form);
    // <form data-open="May to September">: only those months can be chosen.
    if (form.dataset.open) { var kept = shutMonths, on; shutMonths = {}; markMonths(form.dataset.open); on = shutMonths; shutMonths = kept; if (Object.keys(on).length) months.forEach(function (_, i) { if (!on[i]) shutMonths[i] = true; }); shutText = shutWords(); var season = form.dataset.open; }
    // No bookings in the past or on a closed day.
    all('input[type="date"]', form).forEach(function (f) {
      if (/birth|born|dob|last (?!night|day)|since/i.test(labelOf(f) + f.name)) return;
      var now = new Date(), two = function (x) { return (x < 10 ? "0" : "") + x; };
      if (!f.min) f.min = now.getFullYear() + "-" + two(now.getMonth() + 1) + "-" + two(now.getDate());
      if (stay || !(closedDays.length || shutText)) return;
      var usual = season ? season.trim() + " only" + (closedText ? ", closed " + closedText : "") : "Closed " + (closedText && shutText ? closedText + ", and in " + shutText : closedText || "in " + shutText);
      var hint = make("span", "hint", usual), check = function () {
        var date = f.value ? noon(f.value) : null, d = date ? date.getDay() : -1, off = date && shutMonths[date.getMonth()], shut = !!off || closedDays.indexOf(d) >= 0;
        var why = off ? (season ? "This runs " + season.trim() + ". Please choose a date in those months." : "We're closed in " + months[date.getMonth()] + ". Please choose another month.") : "We're closed on " + names[d] + "s. Please choose another day.";
        f.setCustomValidity(shut ? why : "");
        hint.textContent = shut ? why : usual;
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

    if (stay) planStay(form, stay);
    else { chooseDate(form); countPlaces(form); }

    // "book.html?cabin=The Lantern" arrives with that one chosen.
    new URLSearchParams(location.search).forEach(function (v) {
      all("select option", form).forEach(function (o) { var a = plain(o.textContent), b = plain(v); if (o.value && b && ((" " + a + " ").indexOf(" " + b + " ") >= 0 || plain(o.value) === b)) { o.closest("select").value = o.value; o.closest("select").dispatchEvent(new Event("change", { bubbles: true })); } });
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
        if (f.disabled || ((f.type === "radio" || f.type === "checkbox") && !f.checked) || f.type === "hidden" || f.type === "submit" || !f.value.trim()) return;
        var value = f.type === "date" ? new Date(f.value + "T12:00").toLocaleDateString(/-/.test(document.documentElement.lang) ? document.documentElement.lang : undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" }) : f.tagName === "SELECT" ? f.selectedOptions[0].textContent.trim() : f.type === "checkbox" && f.value === "on" ? "Yes" : f.value.trim();
        lines.push(labelOf(f) + ": " + value);
        var row = make("div"); row.append(make("dt", "", labelOf(f)), make("dd", "", value)); details.append(row);
      });
      if (form.planTotal) { lines.push("Total shown: " + form.planTotal); var cost = make("div"); cost.append(make("dt", "", "Total"), make("dd", "", form.planTotal)); details.append(cost); }
      var help = make("p"); done.textContent = "";
      if (to) {
        done.append(make("p", "ready-title", "Now press send in your email app"));
        help.append("Nothing has been sent yet. If no email opened, please "); contact(help);
      } else {
        done.append(make("p", "ready-title", "This form isn't connected yet"));
        help.append("Nothing has been sent. To pass on these details, please "); contact(help);
      }
      done.append(details, help); note.hidden = true;
      if (navigator.clipboard) {
        var copy = make("button", "btn quiet", "Copy these details"); copy.type = "button";
        copy.addEventListener("click", function () { navigator.clipboard.writeText(lines.join("\n")).then(function () { copy.textContent = "Copied"; }, function () { copy.remove(); }); });
        done.append(copy);
      }
      if (to) location.href = "mailto:" + to + "?subject=" + encodeURIComponent(form.dataset.subject || "Message from the website") + "&body=" + encodeURIComponent(lines.join("\r\n"));
    }, true);
  });

  // On a phone, keep the ways to get in touch in reach once the first screen has gone.
  var action = document.querySelector('main a.btn[href^="#"]'), form = document.querySelector("form:not([data-filter])");
  if (action && (action.getAttribute("href").length < 2 || !document.querySelector(action.getAttribute("href")))) action = null;
  if (!action && !form) action = document.querySelector('header .btn[href$=".html"], header .btn[href*=".html?"]');
  if ((phone || action) && document.querySelector(".hero")) {
    var bar = make("div", "kit-reach");
    // With no form to fill in, the call is what the visitor came for.
    var ringFirst = phone && !texts && !document.querySelector("form");
    if (phone) { var call = make("a", "btn" + (action && !ringFirst ? " quiet" : ""), texts ? "Text us" : ringFirst ? "Call " + phoneText : "Call"); call.href = phone.getAttribute("href"); call.setAttribute("aria-label", (texts ? "Text " : "Call ") + phoneText); bar.append(call); }
    if (action) { var go = make("a", "btn" + (ringFirst ? " quiet" : ""), action.textContent.trim()); go.href = action.getAttribute("href"); bar.append(go); }
    document.body.append(bar);
    var place = function () {
      var hero = document.querySelector(".hero .actions") || document.querySelector(".hero"), box = form && form.getBoundingClientRect();
      bar.classList.toggle("on", hero.getBoundingClientRect().bottom < 0 && !(box && box.top < innerHeight * 0.8 && box.bottom > 0));
    };
    addEventListener("scroll", place, { passive: true }); addEventListener("resize", place); place();
  }
})();`;
