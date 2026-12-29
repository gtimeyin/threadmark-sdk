import { Component, Input, input } from "@angular/core";

@Component({
  selector: "review-approval",
  standalone: true,
  templateUrl: "./approve.html",
  styleUrl: "./approve.css"
})
export class ApprovalAction {
  readonly label = input.required<string>();
  @Input() count = 1;
  @Input() disabled = false;
  approved = false;
}
