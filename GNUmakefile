EDITOR_DIR ?= .local-editor
EDITOR_HTML_DIR := site
EDITOR_NOTES_HOME := About Us.md
ifneq ($(MAKECMDGOALS),db)
site_make_goals := $(MAKECMDGOALS)
MAKECMDGOALS := $(filter-out db,$(MAKECMDGOALS))
-include $(EDITOR_DIR)/editor.mk
MAKECMDGOALS := $(site_make_goals)
endif

.PHONY: db
db:
	@printf '%s\n' '{"version":1,"kind":"website","path":"site/index.html","url":"https://thedynamiclinker.com/"}'
