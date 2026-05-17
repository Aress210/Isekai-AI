---
name: Web App Recreation with Token Tracking
overview: Recreate the application as a simple web application using HTML, CSS, and JavaScript, runnable locally in a browser, with optional PWA features for a fullscreen experience. This plan also incorporates a chat renaming feature and real-time token/price estimation using OpenRouter's API, along with all-time usage tracking and a reset function.
todos:
  - id: create-project-files
    content: Create index.html, style.css, script.js, and an optional images directory and manifest.json.
    status: completed
  - id: implement-html-structure
    content: Develop the basic HTML structure in index.html.
    status: completed
  - id: implement-css-styling
    content: Add styling to style.css for visual presentation.
    status: completed
  - id: implement-javascript-logic
    content: Write the core application logic in script.js.
    status: completed
  - id: setup-local-server
    content: Provide instructions for running a local HTTP server using Python.
    status: completed
  - id: create-pwa-manifest
    content: Create manifest.json for PWA features (optional but recommended for fullscreen).
    status: completed
  - id: link-pwa-manifest
    content: Link manifest.json in index.html.
    status: completed
  - id: update-html-for-rename
    content: Update index.html with rename button and modal.
    status: pending
  - id: update-css-for-rename
    content: Update style.css for rename UI elements.
    status: pending
  - id: implement-rename-logic
    content: Implement rename logic in script.js.
    status: pending
  - id: integrate-openrouter-usage
    content: Modify existing API calls to OpenRouter to capture the `usage` object from API responses.
    status: pending
  - id: display-chat-usage
    content: Implement state management for the current chat's token and cost, and update the UI after each user message and AI response.
    status: pending
  - id: all-time-usage
    content: Implement persistent storage for all-time usage, and create a "Usage" button to display it.
    status: pending
  - id: reset-all-time-usage
    content: Implement a "Reset" button to clear all-time usage data.
    status: pending
  - id: test-web-app
    content: Test the web application on desktop and mobile browsers.
    status: pending
isProject: false
---

# Plan: Web App Recreation with Chat Rename and Token Tracking

This plan outlines the process of building your application as a web-based experience, leveraging HTML, CSS, and JavaScript. This approach avoids the need for Android Studio and associated admin privileges, allowing you to develop and test within your browser. Additionally, it incorporates a new feature to rename chat sessions, and integrates OpenRouter's API for real-time token and price estimation, including all-time usage tracking.

## 1. Project Setup

We will establish a foundational project structure for a basic web application.

*   Create a root directory for your project.
*   Inside, create the core files: `index.html`, `style.css`, and `script.js`.
*   Optionally, create an `images` subdirectory for any assets and a `manifest.json` file for PWA capabilities.

## 2. Implement Core Application

Develop the user interface and application logic using standard web technologies.

*   **HTML Structure:** Define the main content and layout of your application within `[index.html](index.html)`. This will be the skeleton of your app.
*   **CSS Styling:** Apply visual styles and layout adjustments to `[style.css](style.css)` to control the look and feel of your application.
*   **JavaScript Logic:** Implement all interactive elements, event handling, and core application logic in `[script.js](script.js)`. This file will bring your app to life.

## 3. Local Development Server

To run and test your web application, you'll need a local HTTP server. Python's built-in server is a simple, admin-free solution.

*   Navigate to your project's root directory in Cursor's terminal.
*   Start a local HTTP server using `python -m http.server 8000` (or `python -m SimpleHTTPServer 8000` for Python 2).
*   Access your application by opening a web browser and navigating to `http://localhost:8000`.

## 4. Progressive Web App (PWA) Enhancements (Optional for Fullscreen Experience)

To give your web app an "app-like" feel, including fullscreen display and home screen installation, we can add PWA features.

*   **Create `[manifest.json](manifest.json)`:** Define metadata for your app, including its name, icons, and most importantly, the `display` mode (e.g., `"standalone"` or `"fullscreen"`).
    ```json
    {
      "name": "Your App Name",
      "short_name": "YourApp",
      "start_url": ".",
      "display": "standalone", // or "fullscreen"
      "background_color": "#ffffff",
      "theme_color": "#000000",
      "icons": [
        {
          "src": "images/icon.png",
          "sizes": "192x192",
          "type": "image/png"
        }
      ]
    }
    ```
*   **Link Manifest:** Include a reference to your `manifest.json` in the `<head>` section of your `[index.html](index.html)` file.
    ```html
    <link rel="manifest" href="manifest.json">
    ```

## 5. Implement Chat Renaming Feature

Add functionality to allow users to rename chat sessions.

*   **Update `index.html`**: Add a rename button to each chat item in the sidebar and a rename modal/dialog.
*   **Update `style.css`**: Add styling for the new rename UI elements.
*   **Update `script.js`**: Implement functions to open the rename modal, handle form submission, update the chat title in the application `state`, and re-render the chat list.

## 6. Token and Price Estimation with OpenRouter

Integrate OpenRouter's API to track real-time token usage and cost estimations within the application.

*   **OpenRouter API Integration:**
    *   Modify existing API calls to OpenRouter to capture the `usage` object from API responses. This object will contain `prompt_tokens`, `completion_tokens`, and `cost`.
    *   No separate API key setup is required for usage tracking; the same key used for model inference will suffice.
*   **Display in Chat Bar:**
    *   Implement state management (e.g., using `localStorage` for current chat) to store the cumulative token and cost for the active conversation.
    *   Create a dedicated UI element at the top of the chat bar to display these real-time metrics.
    *   Ensure the display updates immediately after each user message is sent AND after the AI's response is received.
*   **All-Time Usage and Reset Functionality:**
    *   Implement persistent storage (e.g., `localStorage` or `IndexedDB` for client-side) to store cumulative all-time usage data (tokens and cost).
    *   Add a prominent "Usage" button on the main screen. When clicked, this button will display a detailed breakdown of all-time usage, including data from deleted chats.
    *   Include a "Reset" button that clears all stored all-time usage data. A confirmation prompt should precede this action to prevent accidental data loss.

## 7. Testing and Iteration

Test your application on various devices.

*   **Desktop Browser:** Verify functionality and appearance on your computer's web browser.
*   **Mobile Browser:** For testing on a physical mobile device, ensure your computer and phone are on the same Wi-Fi network. Find your computer's local IP address and access the app via `http://YOUR_COMPUTER_IP:8000` on your mobile browser. Mobile browsers will also offer to "install" the PWA if `manifest.json` is configured correctly, allowing you to test the fullscreen experience.
