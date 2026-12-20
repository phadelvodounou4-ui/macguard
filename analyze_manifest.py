import zipfile
import re

z = zipfile.ZipFile('MacGuard.apk')
manifest = z.read('AndroidManifest.xml').decode('utf-16')

# Find the application block
app_start = manifest.find('application')
app_end = manifest.find('</application>', app_start)
app_block = manifest[app_start:app_end]

# Find all activities
activities = re.findall(r'(?s)activity[^>]*intent-filter[^>]*>(.*?)</intent-filter>', app_block, re.IGNORECASE)
for i, act in enumerate(activities[:5]):
    print(f"Activity {i+1}:")
    # Extract the name
    name_match = re.search(r'name="([^"]+)"', act)
    if name_match:
        print(f"  Name: {name_match.group(1)}")
    # Extract action
    action_match = re.search(r'android\.intent\.action\.([^\s>]+)', act)
    if action_match:
        print(f"  Action: {action_match.group(1)}")
    # Extract category
    cat_match = re.findall(r'android\.intent\.category\.([^\s>]+)', act)
    if cat_match:
        print(f"  Categories: {cat_match}")
    print()