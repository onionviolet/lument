# Loops and recursion (made up)

## Running total
Fill in the values after each pass.

```python
total = 0
for i in range(1, 4):
    total += i
```

| Pass | i | total |
|---|---|---|
| 1 | 1 | 1 |
| 2 | 2 | 3 |

### Why
Each pass adds i to the previous total.

## What does it print
```python
print("a" * 3)
```
### Output
```
aaa
```

## Reverse a list
Write a function that reverses a list without slicing.

### Answer
```python
def reverse(xs):
    out = []
    while xs:
        out.append(xs.pop())
    return out
```
### Check
- Uses a loop
- Returns a list
