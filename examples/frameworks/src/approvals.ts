import { Component } from "@angular/core";
import { ApprovalAction } from "./ui/approve.component";

@Component({
  selector: "review-panel",
  imports: [ApprovalAction],
  standalone: true,
  template: '<review-approval label="Approve release" [count]="2"></review-approval>'
})
export class Approvals {}
