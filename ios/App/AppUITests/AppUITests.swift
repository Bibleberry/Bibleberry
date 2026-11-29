import XCTest

/// Upper-bound waits for hosted CI simulators.
///
/// GitHub-hosted macOS VMs are frequently overloaded: hosted runs have recorded `simctl launch`
/// taking >60s, host `ps` taking >15s, and WebKit logging
/// `ProcessThrottlerTimedActivity::activityTimedOut: Client navigation (timeout: 30 sec)` before the
/// first WKWebView paint (see docs/testing/granite-lantern-phase2-ios-harness-hardening.md). These are
/// *maximum* waits: on a healthy machine every check returns as soon as the element appears, so they
/// add no time to passing runs. They never relax what is asserted — every element must still render.
private enum Wait {
    /// App process reaching the foreground after `launch()` / `activate()`.
    static let foreground: TimeInterval = 60
    /// First WKWebView paint after a cold launch (WebKit content process spawn + bundle load).
    static let firstRender: TimeInterval = 90
    /// Any later in-app navigation or re-render.
    static let element: TimeInterval = 30
    /// An existing element settling into a hittable position (layout, scroll, animation).
    static let hittable: TimeInterval = 15
}

final class AppUITests: XCTestCase {
    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    /// Attaches a diagnostic screenshot to the result bundle.
    ///
    /// Screenshots are evidence only: no assertion depends on them. On overloaded hosted VMs the
    /// screenshot request itself can time out (run 46286478233: "Failed to get screenshot: Timed out
    /// while requesting screenshot."), which XCTest records as a fatal failure. Only that exact capture
    /// failure is tolerated here, as a non-strict expected failure; every UI assertion around these
    /// calls is unchanged and any other issue raised inside still fails the test.
    private func attachScreenshot(named name: String) {
        let options = XCTExpectedFailure.Options()
        options.isStrict = false
        options.issueMatcher = { issue in
            issue.compactDescription.contains("Failed to get screenshot")
        }
        let previousContinue = continueAfterFailure
        continueAfterFailure = true
        defer { continueAfterFailure = previousContinue }
        XCTExpectFailure(
            "Evidence screenshot capture can time out on overloaded hosted simulators",
            options: options
        ) {
            let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
            attachment.name = name
            attachment.lifetime = .keepAlways
            add(attachment)
        }
    }

    private func exactButton(_ label: String, in app: XCUIApplication) -> XCUIElement {
        app.buttons.matching(NSPredicate(format: "label == %@", label)).firstMatch
    }

    private func buttonContaining(_ text: String, in app: XCUIApplication) -> XCUIElement {
        app.buttons.matching(NSPredicate(format: "label CONTAINS[c] %@", text)).firstMatch
    }

    private func staticTextContaining(_ text: String, in app: XCUIApplication) -> XCUIElement {
        app.staticTexts.matching(NSPredicate(format: "label CONTAINS[c] %@", text)).firstMatch
    }

    /// Waits (bounded) for an element to become hittable instead of sampling `isHittable` once,
    /// which fails spuriously while a slow VM is still laying out or animating.
    private func waitForHittable(_ element: XCUIElement, timeout: TimeInterval = Wait.hittable) -> Bool {
        if element.isHittable { return true }
        let expectation = XCTNSPredicateExpectation(
            predicate: NSPredicate(format: "isHittable == true"),
            object: element
        )
        return XCTWaiter().wait(for: [expectation], timeout: timeout) == .completed
    }

    private func tapWhenReady(_ element: XCUIElement) {
        XCTAssertTrue(element.waitForExistence(timeout: Wait.element), "Expected element to exist before tapping: \(element)")
        XCTAssertTrue(waitForHittable(element), "Expected element to be hittable: \(element)")
        element.tap()
    }

    private func scrollToAndTapContent(_ element: XCUIElement, in app: XCUIApplication) {
        XCTAssertTrue(element.waitForExistence(timeout: Wait.element), "Expected element to exist before tapping: \(element)")
        let maxSafeMidY = app.frame.height - 120
        for _ in 0..<5 {
            if element.isHittable && element.frame.midY > 60 && element.frame.midY < maxSafeMidY {
                break
            }
            if element.frame.midY <= 60 {
                app.swipeDown()
            } else {
                app.swipeUp()
            }
            Thread.sleep(forTimeInterval: 0.4)
        }
        XCTAssertTrue(waitForHittable(element), "Expected element to become hittable: \(element)")
        element.tap()
    }

    func testBundledReaderLaunchLifecycleAndRestart() throws {
        let app = XCUIApplication()
        app.launch()

        XCTAssertTrue(app.wait(for: .runningForeground, timeout: Wait.foreground), "App failed to enter foreground on launch")
        XCTAssertTrue(app.webViews.firstMatch.waitForExistence(timeout: Wait.firstRender), "Capacitor WKWebView did not appear")

        // Verify bundled web entrypoint rendered real onboarding UI rather than a blank/error screen.
        let continueButton = exactButton("Continue", in: app)
        XCTAssertTrue(continueButton.waitForExistence(timeout: Wait.firstRender), "Onboarding Continue button not rendered in WKWebView")
        XCTAssertTrue(
            staticTextContaining("quiet place", in: app).waitForExistence(timeout: Wait.element),
            "Onboarding headline did not render in WKWebView"
        )
        attachScreenshot(named: "01-onboarding-step1")

        // Complete onboarding -> Today screen.
        scrollToAndTapContent(continueButton, in: app)
        let continueToTodayButton = exactButton("Continue to Today", in: app)
        XCTAssertTrue(continueToTodayButton.waitForExistence(timeout: Wait.element), "Onboarding step 2 did not appear")
        scrollToAndTapContent(continueToTodayButton, in: app)

        // Verify primary tabs are exposed in the WebView accessibility tree and Today content renders.
        let todayTab = exactButton("Today", in: app)
        let foundationsTab = exactButton("Foundations", in: app)
        let archiveTab = exactButton("Archive", in: app)
        let moreTab = exactButton("More", in: app)

        XCTAssertTrue(todayTab.waitForExistence(timeout: Wait.element), "Today tab missing after onboarding")
        XCTAssertTrue(foundationsTab.exists, "Foundations tab missing")
        XCTAssertTrue(archiveTab.exists, "Archive tab missing")
        XCTAssertTrue(moreTab.exists, "More tab missing")
        XCTAssertTrue(
            staticTextContaining("SCRIPTURE CHALLENGE", in: app).waitForExistence(timeout: Wait.element),
            "Today Scripture Challenge eyebrow did not render"
        )
        attachScreenshot(named: "02-today-screen")

        // Ordinary shell tab navigation.
        tapWhenReady(foundationsTab)
        XCTAssertTrue(
            staticTextContaining("A Place to Begin", in: app).waitForExistence(timeout: Wait.element),
            "Foundations view did not render"
        )
        tapWhenReady(archiveTab)
        XCTAssertTrue(
            staticTextContaining("Explore Past Scripture Challenges", in: app).waitForExistence(timeout: Wait.element),
            "Archive view did not render"
        )
        tapWhenReady(todayTab)

        // Background and return to foreground.
        XCUIDevice.shared.press(.home)
        Thread.sleep(forTimeInterval: 2.0)
        app.activate()
        XCTAssertTrue(app.wait(for: .runningForeground, timeout: Wait.foreground), "App failed to resume to foreground")
        XCTAssertTrue(foundationsTab.waitForExistence(timeout: Wait.element), "Primary UI missing after foreground resume")
        tapWhenReady(foundationsTab)
        XCTAssertTrue(
            staticTextContaining("A Place to Begin", in: app).waitForExistence(timeout: Wait.element),
            "WebView UI unresponsive after foreground resume"
        )
        attachScreenshot(named: "03-after-foreground")

        // Terminate and relaunch: onboarding completion persists in WKWebView localStorage.
        app.terminate()
        app.launch()
        XCTAssertTrue(app.wait(for: .runningForeground, timeout: Wait.foreground), "App failed to enter foreground on relaunch")
        XCTAssertTrue(todayTab.waitForExistence(timeout: Wait.firstRender), "Today tab missing after terminate and relaunch")
        XCTAssertFalse(
            exactButton("Continue to Today", in: app).exists,
            "App reverted to onboarding after terminate and relaunch"
        )
        attachScreenshot(named: "04-after-terminate-relaunch")

        // Verify More -> Privacy & local data -> Reset local app data -> Erase & reset restores onboarding.
        tapWhenReady(moreTab)
        scrollToAndTapContent(buttonContaining("Privacy & local data", in: app), in: app)
        XCTAssertTrue(
            staticTextContaining("PRIVACY & LOCAL DATA", in: app).waitForExistence(timeout: Wait.element),
            "Privacy & local data view did not render"
        )
        let resetButton = exactButton("Reset local app data", in: app)
        XCTAssertTrue(resetButton.waitForExistence(timeout: Wait.element), "Reset local app data button missing")
        attachScreenshot(named: "05-privacy-local-data")

        scrollToAndTapContent(resetButton, in: app)
        XCTAssertTrue(
            staticTextContaining("Reset all local app data?", in: app).waitForExistence(timeout: Wait.element),
            "Reset confirmation panel did not appear"
        )
        let eraseButton = exactButton("Erase & reset", in: app)
        scrollToAndTapContent(eraseButton, in: app)

        XCTAssertTrue(
            exactButton("Continue", in: app).waitForExistence(timeout: Wait.element),
            "Onboarding Continue button did not reappear after Erase & reset"
        )
        XCTAssertTrue(
            staticTextContaining("quiet place", in: app).waitForExistence(timeout: Wait.element),
            "Onboarding headline did not reappear after Erase & reset"
        )
        XCTAssertFalse(
            exactButton("Today", in: app).exists,
            "Today tab should not remain visible after Erase & reset"
        )
        XCTAssertFalse(
            staticTextContaining("Unable to reset local app data", in: app).exists,
            "Reset failed with storage unavailable error"
        )
        attachScreenshot(named: "06-after-privacy-reset")

        // Terminate and relaunch after reset: onboarding remains restored.
        app.terminate()
        app.launch()
        XCTAssertTrue(app.wait(for: .runningForeground, timeout: Wait.foreground), "App failed to enter foreground after reset relaunch")
        XCTAssertTrue(
            exactButton("Continue", in: app).waitForExistence(timeout: Wait.firstRender),
            "Onboarding Continue button missing after terminate and relaunch post-reset"
        )
        XCTAssertFalse(
            exactButton("Today", in: app).exists,
            "Today tab unexpectedly reappeared after post-reset relaunch"
        )
        attachScreenshot(named: "07-after-reset-relaunch")
    }
}
