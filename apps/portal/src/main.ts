import { bootstrapApplication } from '@angular/platform-browser';
import { defineModalDock } from '@stavgian/modal-dock';
import { appConfig } from './app/app.config';
import { AppComponent } from './app/app.component';

// Windows that MFEs open live in the shell, so they outlive the MFE's page.
defineModalDock();

bootstrapApplication(AppComponent, appConfig).catch((err) =>
  console.error(err)
);
