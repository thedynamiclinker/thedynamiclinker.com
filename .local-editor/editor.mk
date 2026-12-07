PYTHON ?= python3
PORT ?= 8000
CHANGES_PORT ?= 8001
EDITOR_HTML_DIR ?= .

# The workspace may have installed an ignored Makefile with its own targets.
ifneq ($(wildcard Makefile),)
editor_make_goals := $(MAKECMDGOALS)
MAKECMDGOALS := $(filter-out changes serve,$(MAKECMDGOALS))
include Makefile
MAKECMDGOALS := $(editor_make_goals)
endif

.PHONY: changes serve
changes serve:
	$(PYTHON) -B "$(EDITOR_DIR)/changes.py" --root "$(CURDIR)" --html-dir "$(EDITOR_HTML_DIR)" \
		$(if $(EDITOR_HTML_FALLBACK),--html-fallback "$(EDITOR_HTML_FALLBACK)") \
		$(if $(EDITOR_NOTES_HOME),--notes-home "$(EDITOR_NOTES_HOME)") \
		--port "$(if $(filter changes,$@),$(CHANGES_PORT),$(PORT))"
