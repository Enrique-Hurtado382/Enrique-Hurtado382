class Form {
  title() { return this; }
  body() { return this; }
  button() { return this; }
  toggle() { return this; }
  async show() { return { canceled: true }; }
}
export class ActionFormData extends Form {}
export class ModalFormData extends Form {}
