// .api editor webview. The text document is the source of truth; every change goes through the extension.
(function () {
  const vscode = acquireVsCodeApi();
  let state = null;

  function send(operation) {
    vscode.postMessage({ type: "op", operation: operation });
  }

  function el(tag, attrs, children) {
    const node = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (key) {
      const value = attrs[key];
      if (key === "class") {
        node.className = value;
      } else if (key.indexOf("on") === 0) {
        node.addEventListener(key.slice(2), value);
      } else if (key === "checked" || key === "selected" || key === "disabled" || key === "readOnly") {
        node[key] = Boolean(value);
      } else if (key === "value") {
        node.value = value;
      } else if (value !== undefined && value !== null) {
        node.setAttribute(key, value);
      }
    });
    (children || []).forEach(function (child) {
      if (child !== null && child !== undefined && child !== false) {
        node.appendChild(typeof child === "string" ? document.createTextNode(child) : child);
      }
    });
    return node;
  }

  function text(value, onChange, attrs) {
    return el("input", Object.assign({ type: "text", value: value || "", onchange: function (event) { onChange(event.target.value.trim()); } }, attrs || {}));
  }

  function render() {
    const app = document.getElementById("app");
    app.textContent = "";
    if (!state) {
      app.appendChild(el("p", {}, ["Loading…"]));
      return;
    }
    const model = state.model;
    app.appendChild(
      el("header", {}, [
        el("h1", {}, [state.name]),
        el("span", { class: "meta" }, ["Bindings API"]),
        el("span", { class: "actions" }, [
          el("button", { title: "Add the fields and setters of the component class as bindings", onclick: function () { send({ op: "addJavaBindings" }); } }, ["Add bindings from Java"]),
          el("button", { onclick: function () { vscode.postMessage({ type: "openText" }); } }, ["Open as text"]),
        ]),
      ]),
    );
    if (state.error) {
      app.appendChild(el("div", { class: "error" }, [state.error]));
    }

    app.appendChild(
      el("div", { class: "form" }, [
        el("label", {}, ["class", text(model.className, function (value) { send({ op: "setClass", value: value }); })]),
        el("label", { class: "inline" }, [
          el("input", { type: "checkbox", checked: model.componentContent, onchange: function (event) { send({ op: "setComponentContent", value: event.target.checked }); } }),
          " wraps content (WOComponentContent)",
        ]),
      ]),
    );

    const defaultsOptions = [""].concat(state.defaults);
    const bindingRows = model.bindings.map(function (binding, index) {
      const options = defaultsOptions.indexOf(binding.defaults) < 0 ? defaultsOptions.concat([binding.defaults]) : defaultsOptions;
      return el("tr", {}, [
        el("td", {}, [text(binding.name, function (value) { if (value) { send({ op: "renameBinding", index: index, value: value }); } })]),
        el("td", { class: "center" }, [el("input", { type: "checkbox", title: "Required", checked: binding.required, onchange: function (event) { send({ op: "setRequired", index: index, value: event.target.checked }); } })]),
        el("td", {}, [
          el(
            "select",
            { onchange: function (event) { send({ op: "setDefaults", index: index, value: event.target.value }); } },
            options.map(function (option) { return el("option", { value: option, selected: option === binding.defaults }, [option || "(none)"]); }),
          ),
        ]),
        el("td", { class: "kept" }, [binding.extra.map(function (pair) { return pair[0] + "=" + pair[1]; }).join(" ")]),
        el("td", {}, [
          el("button", { class: "icon", title: "Move up", disabled: index === 0, onclick: function () { send({ op: "moveBinding", index: index, delta: -1 }); } }, ["↑"]),
          el("button", { class: "icon", title: "Move down", disabled: index === model.bindings.length - 1, onclick: function () { send({ op: "moveBinding", index: index, delta: 1 }); } }, ["↓"]),
          el("button", { class: "icon", title: "Delete binding", onclick: function () { send({ op: "removeBinding", index: index }); } }, ["✕"]),
        ]),
      ]);
    });
    const newBinding = el("input", { type: "text", placeholder: "New binding" });
    const addBinding = function () {
      const name = newBinding.value.trim();
      if (name) {
        send({ op: "addBinding", name: name });
      }
    };
    newBinding.addEventListener("keydown", function (event) { if (event.key === "Enter") { addBinding(); } });
    app.appendChild(
      el("section", {}, [
        el("h2", {}, ["Bindings"]),
        el("table", {}, [
          el("thead", {}, [el("tr", {}, ["name", "required", "defaults", "other", ""].map(function (label) { return el("th", {}, [label]); }))]),
          el("tbody", {}, bindingRows),
        ]),
        el("span", { class: "adder" }, [newBinding, el("button", { onclick: addBinding }, ["Add"])]),
      ]),
    );

    const validationRows = model.validations.map(function (validation, index) {
      const editable = validation.expression !== undefined && validation.expression !== null;
      return el("tr", {}, [
        el("td", {}, [text(validation.message, function (value) { send({ op: "setMessage", index: index, value: value }); })]),
        el("td", {}, [
          editable
            ? text(validation.expression, function (value) { send({ op: "setExpression", index: index, value: value }); }, { class: "code" })
            : el("span", { class: "kept", title: "This condition uses elements such as <count> that only the text view can edit." }, ["(kept as written; edit as text)"]),
        ]),
        el("td", {}, [el("button", { class: "icon", title: "Delete validation", onclick: function () { send({ op: "removeValidation", index: index }); } }, ["✕"])]),
      ]);
    });
    const newMessage = el("input", { type: "text", placeholder: "Message" });
    const newExpression = el("input", { type: "text", placeholder: "unbound(value) && unbound(action)", class: "code" });
    app.appendChild(
      el("section", {}, [
        el("h2", {}, ["Validations"]),
        el("p", { class: "hint" }, ["The message shows when the condition holds. Conditions use bound(x), unbound(x), settable(x), unsettable(x), gettable(x), ungettable(x), !, &&, ||, and parentheses."]),
        el("table", {}, [
          el("thead", {}, [el("tr", {}, ["message", "condition", ""].map(function (label) { return el("th", {}, [label]); }))]),
          el("tbody", {}, validationRows),
        ]),
        el("span", { class: "adder" }, [
          newMessage,
          newExpression,
          el("button", { onclick: function () {
            if (newMessage.value.trim() && newExpression.value.trim()) {
              send({ op: "addValidation", message: newMessage.value.trim(), expression: newExpression.value.trim() });
            }
          } }, ["Add"]),
        ]),
      ]),
    );
  }

  window.addEventListener("message", function (event) {
    if (event.data.type === "state") {
      state = event.data;
      render();
    }
  });
  render();
  vscode.postMessage({ type: "ready" });
})();
