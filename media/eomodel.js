// EOModel editor webview. The extension owns the model; this page renders its view and sends operations.
(function () {
  const vscode = acquireVsCodeApi();
  const saved = vscode.getState() || {};
  let state = null;
  let fields = { entity: [], attribute: [], relationship: [] };
  let selected = saved.selected || null;
  let tab = saved.tab || "entities";
  let notice = "";
  let error = "";

  const DELETE_RULES = ["", "EODeleteRuleNullify", "EODeleteRuleCascade", "EODeleteRuleDeny", "EODeleteRuleNoAction"];
  const ATTRIBUTE_COLUMNS = ["columnName", "prototypeName", "externalType", "valueClassName", "valueType", "width"];

  function op(name) {
    const args = Array.prototype.slice.call(arguments, 1);
    error = "";
    vscode.postMessage({ type: "op", op: name, args: args });
  }

  function remember() {
    vscode.setState({ selected: selected, tab: tab });
  }

  function el(tag, attrs, children) {
    const node = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (key) {
      const value = attrs[key];
      if (key === "class") {
        node.className = value;
      } else if (key.indexOf("on") === 0) {
        node.addEventListener(key.slice(2), value);
      } else if (key === "checked" || key === "selected" || key === "disabled") {
        node[key] = Boolean(value);
      } else if (key === "value") {
        node.value = value;
      } else if (value !== undefined && value !== null) {
        node.setAttribute(key, value);
      }
    });
    (children || []).forEach(function (child) {
      if (child === null || child === undefined || child === false) {
        return;
      }
      node.appendChild(typeof child === "string" ? document.createTextNode(child) : child);
    });
    return node;
  }

  function text(value, onChange, attrs) {
    return el("input", Object.assign({ type: "text", value: value || "", onchange: function (event) { onChange(event.target.value.trim()); } }, attrs || {}));
  }

  function yesNo(value, onChange, title) {
    return el("input", { type: "checkbox", title: title, checked: value === "Y" || value === "true", onchange: function (event) { onChange(event.target.checked ? "Y" : "N"); } });
  }

  function flag(value, onChange, title) {
    return el("input", { type: "checkbox", title: title, checked: value, onchange: function (event) { onChange(event.target.checked); } });
  }

  function select(value, options, onChange) {
    return el(
      "select",
      { onchange: function (event) { onChange(event.target.value); } },
      options.map(function (option) {
        return el("option", { value: option, selected: option === (value || "") }, [option || "(none)"]);
      }),
    );
  }

  function adder(placeholder, onAdd) {
    const input = el("input", { type: "text", placeholder: placeholder });
    const add = function () {
      const name = input.value.trim();
      if (name) {
        onAdd(name);
        input.value = "";
      }
    };
    input.addEventListener("keydown", function (event) {
      if (event.key === "Enter") {
        add();
      }
    });
    return el("span", { class: "adder" }, [input, el("button", { onclick: add }, ["Add"])]);
  }

  function render() {
    const app = document.getElementById("app");
    app.textContent = "";
    if (!state) {
      app.appendChild(el("p", {}, ["Loading model…"]));
      return;
    }
    const names = state.entities.map(function (entity) { return entity.name; });
    if (!selected || names.indexOf(selected) < 0) {
      selected = names[0] || null;
    }
    app.appendChild(
      el("header", {}, [
        el("h1", {}, [state.name, state.dirty ? el("span", { class: "dirty", title: "Unsaved changes" }, [" ●"]) : null]),
        el("span", { class: "meta" }, [[state.fields.adaptorName, state.fields.EOModelVersion && "EOModel " + state.fields.EOModelVersion].filter(Boolean).join(" · ")]),
        el("nav", {}, [
          el("button", { class: tab === "entities" ? "active" : "", onclick: function () { tab = "entities"; remember(); render(); } }, ["Entities"]),
          el("button", { class: tab === "diagram" ? "active" : "", onclick: function () { tab = "diagram"; remember(); render(); } }, ["Diagram"]),
        ]),
        el("span", { class: "actions" }, [
          el("button", { title: "Save the model, then write the _Entity.java and missing Entity.java classes", onclick: function () { vscode.postMessage({ type: "generate" }); } }, ["Generate classes"]),
          el("button", { class: "primary", disabled: !state.dirty, onclick: function () { vscode.postMessage({ type: "save" }); } }, ["Save"]),
          el("button", { disabled: !state.dirty, onclick: function () { vscode.postMessage({ type: "revert" }); } }, ["Revert"]),
        ]),
      ]),
    );
    if (error) {
      app.appendChild(el("div", { class: "error" }, [error]));
    } else if (notice) {
      app.appendChild(el("div", { class: "notice" }, [notice]));
    }
    app.appendChild(tab === "diagram" ? renderDiagram() : renderEntities(names));
  }

  function renderEntities(names) {
    const list = el(
      "ul",
      { class: "entities" },
      names.map(function (name) {
        return el("li", { class: name === selected ? "selected" : "", onclick: function () { selected = name; remember(); render(); } }, [name]);
      }),
    );
    const side = el("aside", {}, [list, adder("New entity", function (name) { selected = name; remember(); op("addEntity", name); })]);
    const entity = state.entities.find(function (item) { return item.name === selected; });
    return el("div", { class: "layout" }, [side, entity ? renderEntity(entity, names) : el("main", {}, [el("p", {}, ["No entities."])])]);
  }

  function renderEntity(entity, names) {
    const name = entity.name;
    const form = el(
      "div",
      { class: "form" },
      [
        el("label", {}, ["name", text(name, function (value) { if (value && value !== name) { selected = value; remember(); op("renameEntity", name, value); } })]),
      ].concat(
        fields.entity.map(function (key) {
          return el("label", {}, [key, text(entity.fields[key], function (value) { op("setEntityField", name, key, value); })]);
        }),
      ),
    );

    const attributeRows = entity.attributes.map(function (attribute) {
      const cell = function (key) {
        return el("td", {}, [text(attribute.fields[key], function (value) { op("updateAttribute", name, attribute.name, key, value); })]);
      };
      return el(
        "tr",
        {},
        [el("td", {}, [text(attribute.name, function (value) { if (value) { op("renameAttribute", name, attribute.name, value); } })])]
          .concat(ATTRIBUTE_COLUMNS.map(cell))
          .concat([
            el("td", { class: "center" }, [yesNo(attribute.fields.allowsNull, function (value) { op("updateAttribute", name, attribute.name, "allowsNull", value); }, "Allows null")]),
            el("td", { class: "center" }, [flag(attribute.primaryKey, function (on) { op("setAttributeFlag", name, attribute.name, "primaryKey", on); }, "Primary key")]),
            el("td", { class: "center" }, [flag(attribute.locking, function (on) { op("setAttributeFlag", name, attribute.name, "locking", on); }, "Used for locking")]),
            el("td", { class: "center" }, [flag(attribute.classProperty, function (on) { op("setAttributeFlag", name, attribute.name, "classProperty", on); }, "Class property")]),
            el("td", {}, [el("button", { class: "icon", title: "Delete attribute", onclick: function () { op("removeAttribute", name, attribute.name); } }, ["✕"])]),
          ]),
      );
    });
    const attributes = el("section", {}, [
      el("h2", {}, ["Attributes"]),
      el("table", {}, [
        el("thead", {}, [el("tr", {}, ["name"].concat(ATTRIBUTE_COLUMNS, ["null", "key", "lock", "class", ""]).map(function (label) { return el("th", {}, [label]); }))]),
        el("tbody", {}, attributeRows),
      ]),
      adder("New attribute", function (value) { op("addAttribute", name, value, {}); }),
    ]);

    const relationshipRows = entity.relationships.map(function (relationship) {
      const update = function (key) {
        return function (value) { op("updateRelationship", name, relationship.name, key, value); };
      };
      return el("tr", {}, [
        el("td", {}, [text(relationship.name, function (value) { if (value) { op("renameRelationship", name, relationship.name, value); } })]),
        el("td", {}, [select(relationship.fields.destination, [""].concat(names), update("destination"))]),
        el("td", { class: "center" }, [yesNo(relationship.fields.isToMany, update("isToMany"), "To many")]),
        el("td", { class: "center" }, [yesNo(relationship.fields.isMandatory, update("isMandatory"), "Mandatory")]),
        el("td", {}, [select(relationship.fields.deleteRule, DELETE_RULES, update("deleteRule"))]),
        el("td", {}, [text(relationship.joins, update("joins"), { placeholder: "source=destination, …" })]),
        el("td", {}, [text(relationship.fields.definition, update("definition"), { placeholder: "flattened key path" })]),
        el("td", { class: "center" }, [flag(relationship.classProperty, function (on) { op("setRelationshipClassProperty", name, relationship.name, on); }, "Class property")]),
        el("td", {}, [el("button", { class: "icon", title: "Delete relationship", onclick: function () { op("removeRelationship", name, relationship.name); } }, ["✕"])]),
      ]);
    });
    const destination = select(names[0], names, function () {});
    const toMany = el("input", { type: "checkbox", title: "To many" });
    const relationships = el("section", {}, [
      el("h2", {}, ["Relationships"]),
      el("table", {}, [
        el("thead", {}, [el("tr", {}, ["name", "destination", "many", "mandatory", "delete rule", "joins", "definition", "class", ""].map(function (label) { return el("th", {}, [label]); }))]),
        el("tbody", {}, relationshipRows),
      ]),
      el("span", { class: "adder-row" }, [
        adder("New relationship", function (value) { op("addRelationship", name, value, destination.value, toMany.checked, ""); }),
        " to ",
        destination,
        el("label", { class: "inline" }, [toMany, " to many"]),
      ]),
    ]);

    return el("main", {}, [
      el("div", { class: "entity-head" }, [
        el("h2", {}, [name]),
        el("button", { onclick: function () { vscode.postMessage({ type: "openFile", args: [name + ".plist"] }); } }, ["Open plist"]),
        el("button", { class: "danger", onclick: function () { op("removeEntity", name); } }, ["Delete entity"]),
      ]),
      form,
      attributes,
      relationships,
      entity.otherKeys.length ? el("p", { class: "kept" }, ["Also kept as is: " + entity.otherKeys.join(", ")]) : null,
    ]);
  }

  function renderDiagram() {
    const entities = state.entities;
    const width = 220;
    const rowHeight = 16;
    const columns = Math.max(1, Math.ceil(Math.sqrt(entities.length)));
    const boxes = {};
    const heights = entities.map(function (entity) { return 30 + Math.min(entity.attributes.length, 12) * rowHeight + 8; });
    const rowMax = [];
    entities.forEach(function (entity, index) {
      const row = Math.floor(index / columns);
      rowMax[row] = Math.max(rowMax[row] || 0, heights[index]);
    });
    let y = 20;
    const rowY = rowMax.map(function (height) { const top = y; y += height + 60; return top; });
    entities.forEach(function (entity, index) {
      const row = Math.floor(index / columns);
      boxes[entity.name] = { x: 20 + (index % columns) * (width + 80), y: rowY[row], w: width, h: heights[index] };
    });
    const svgNs = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNs, "svg");
    svg.setAttribute("width", String(20 + columns * (width + 80)));
    svg.setAttribute("height", String(y));
    const make = function (tag, attrs, content) {
      const node = document.createElementNS(svgNs, tag);
      Object.keys(attrs).forEach(function (key) { node.setAttribute(key, attrs[key]); });
      if (content !== undefined) {
        node.textContent = content;
      }
      svg.appendChild(node);
      return node;
    };
    entities.forEach(function (entity) {
      entity.relationships.forEach(function (relationship) {
        const from = boxes[entity.name];
        const to = boxes[relationship.fields.destination];
        if (!from || !to) {
          return;
        }
        const x1 = from.x + from.w / 2;
        const y1 = from.y + from.h / 2;
        const x2 = to.x + to.w / 2;
        const y2 = to.y + to.h / 2;
        const line = make("line", { x1: x1, y1: y1, x2: x2, y2: y2, class: relationship.fields.isToMany === "Y" ? "rel many" : "rel" });
        const title = document.createElementNS(svgNs, "title");
        title.textContent = entity.name + "." + relationship.name + (relationship.fields.isToMany === "Y" ? " →→ " : " → ") + relationship.fields.destination;
        line.appendChild(title);
      });
    });
    entities.forEach(function (entity) {
      const box = boxes[entity.name];
      const group = make("g", { class: "box", transform: "translate(" + box.x + "," + box.y + ")" });
      group.addEventListener("click", function () { selected = entity.name; tab = "entities"; remember(); render(); });
      const add = function (tag, attrs, content) {
        const node = document.createElementNS(svgNs, tag);
        Object.keys(attrs).forEach(function (key) { node.setAttribute(key, attrs[key]); });
        if (content !== undefined) {
          node.textContent = content;
        }
        group.appendChild(node);
      };
      add("rect", { width: box.w, height: box.h, rx: 4 });
      add("text", { x: 8, y: 19, class: "title" }, entity.name);
      add("line", { x1: 0, y1: 26, x2: box.w, y2: 26 });
      entity.attributes.slice(0, 12).forEach(function (attribute, index) {
        const label = (attribute.primaryKey ? "🔑 " : "") + attribute.name + (attribute.fields.prototypeName ? " : " + attribute.fields.prototypeName : attribute.fields.valueClassName ? " : " + attribute.fields.valueClassName : "");
        add("text", { x: 8, y: 42 + index * rowHeight, class: attribute.classProperty ? "attr" : "attr hidden" }, label);
      });
      if (entity.attributes.length > 12) {
        add("text", { x: box.w - 8, y: 19, class: "more", "text-anchor": "end" }, "+" + (entity.attributes.length - 12));
      }
    });
    return el("div", { class: "diagram" }, [el("p", { class: "hint" }, ["Click an entity to edit it. Thick lines are to-many relationships; hover a line for its name."]), svg]);
  }

  window.addEventListener("message", function (event) {
    const message = event.data;
    if (message.type === "state") {
      state = message.view;
      fields = message.fields;
      notice = message.notice || "";
      render();
    } else if (message.type === "error") {
      error = message.message;
      render();
    }
  });

  render();
  vscode.postMessage({ type: "ready" });
})();
