class PublishAction extends HTMLElement {
  static observedAttributes = ["label", "disabled"];
  constructor() {
    super();
    const root = this.attachShadow({mode:"open"});
    this.action = document.createElement("button");
    this.action.style.cssText = "padding:12px 18px;border:1px solid #14201c;border-radius:6px;background:#e0f354;color:#14201c;font:600 16px system-ui";
    this.action.onclick = () => { this.action.textContent = "Published"; };
    root.append(this.action);
  }
  attributeChangedCallback() {
    this.action.textContent = this.getAttribute("label");
    this.action.disabled = this.hasAttribute("disabled");
  }
}
customElements.define("publish-action", PublishAction);
