CC      := gcc
CFLAGS  := -O2 -Wall -Wextra -std=c11
LDFLAGS := -ldl
TARGET  := cv3_0a36_probe
SRC     := src/cv3_0a36_probe.c

.PHONY: all clean install check

all: $(TARGET)

$(TARGET): $(SRC)
	$(CC) $(CFLAGS) -o $@ $< $(LDFLAGS)

install: $(TARGET)
	install -Dm755 $(TARGET) /usr/local/bin/$(TARGET)

check: $(TARGET)
	./$(TARGET)

clean:
	rm -f $(TARGET)
