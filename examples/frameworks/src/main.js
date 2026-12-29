import "@angular/compiler";
import { provideZonelessChangeDetection } from "@angular/core";
import { bootstrapApplication } from "@angular/platform-browser";
import { createApp } from "vue";
import { mount } from "svelte";
import Reviews from "./Reviews.vue";
import Tasks from "./Tasks.svelte";
import { Approvals } from "./approvals";
import "./ui/PublishAction.js";

createApp(Reviews).mount("#reviews");
mount(Tasks, { target:document.querySelector("#tasks") });
bootstrapApplication(Approvals,{providers:[provideZonelessChangeDetection()]});
